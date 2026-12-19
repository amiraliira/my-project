"""Record or compare a read-only, whole-table snapshot during a paused rc13 cutover.

This is an integrity check, not a backup. Run only with all writers stopped.
Local output contains table names, counts and digests only. Never send it to GitHub.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import sys


def capture(database) -> dict:
    from pak_maintenance.database import _LOCATION_SCHEMA_COLUMNS
    from pak_maintenance.oee_status import OEE_COLUMNS, catalog_objects, inspect_oee
    from psycopg import sql

    if database.config.provider != "postgresql" or database.schema_version != 13:
        raise ValueError("This operator check requires PostgreSQL core 13")
    database.verify_schema()
    tables = set(_LOCATION_SCHEMA_COLUMNS) | {"schema_version"}
    results = {}
    with database.transaction(write=False) as c:
        # Keep a single repeatable-read, read-only snapshot for every table.
        # Stop on a filtered table. This setting never grants access to hidden rows.
        c.execute("SET LOCAL row_security = off")
        c.execute("SET LOCAL TIME ZONE 'UTC'")
        c.execute("SET LOCAL DateStyle TO 'ISO, YMD'")
        c.execute("SET LOCAL statement_timeout = '120s'")
        if c.query("SELECT version FROM public.schema_version LIMIT 2") != [{"version": 13}]:
            raise ValueError("Core changed during preflight")
        oee = inspect_oee(c, catalog_objects(c))["status"]
        if oee == "ready":
            tables.update(OEE_COLUMNS)
        elif oee != "oee-missing":
            raise ValueError("Resolve the partial or inaccessible OEE module first")
        for table in sorted(tables):
            # Hash in PostgreSQL. Only fixed-size digests cross the connection.
            # Sorting the digests makes the check independent of physical row order.
            statement = sql.SQL("""
                SELECT sha256(convert_to(row_to_json(t)::text, 'UTF8')) AS fingerprint
                FROM public.{} AS t ORDER BY 1
            """).format(sql.Identifier(table))
            digest = hashlib.sha256()
            count = 0
            with c.raw.cursor(name="pak_release_check") as rows:
                rows.itersize = 1024
                rows.execute(statement)
                for (fingerprint,) in rows:
                    digest.update(fingerprint)
                    count += 1
            results[table] = {"rows": count, "sha256": digest.hexdigest()}
    return {"format": 1, "core": 13, "tables": results}


def changes(before: dict, after: dict) -> list[str]:
    if (before["format"], before["core"]) != (after["format"], after["core"]):
        raise ValueError("Snapshot version mismatch")
    old, new = before["tables"], after["tables"]
    return sorted(name for name in set(old) | set(new) if old.get(name) != new.get(name))


def record(path: Path, snapshot: dict) -> None:
    data = json.dumps(snapshot, sort_keys=True, indent=2) + "\n"
    with os.fdopen(os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), "w", encoding="utf-8") as file:
        file.write(data)


def private_path(path: Path, backend: Path) -> Path:
    path = path.expanduser().absolute()
    target = path.resolve()
    # The standalone backend lives next to the private PAK-data directory.
    # Staged copies instead live inside the complete, shareable release.
    if path.is_symlink() or target.is_relative_to(backend.resolve()):
        raise ValueError("Use a private file outside the backend")
    for folder in target.parents:
        if folder.name.casefold() in {"ui", "frontend", "pak-project"} or (folder / "RELEASE.json").is_file():
            raise ValueError("Keep the reference outside releases and public UI folders")
    return path


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--record", type=Path, help="New private JSON file outside the release folder")
    mode.add_argument("--compare", type=Path, help="Private JSON recorded before switching code")
    args = parser.parse_args(argv)
    backend = Path(__file__).absolute().parents[1]
    sys.path.insert(0, str(backend))
    try:
        import app
        from app.settings import load_config
        from pak_maintenance.database import Database
        path = private_path(args.record or args.compare, backend)
        before = None
        if args.compare:
            if path.stat().st_size > 65536:
                raise ValueError("Invalid snapshot")
            before = json.loads(path.read_text(encoding="utf-8"))
        snapshot = capture(Database(load_config().database))
        if args.record:
            record(path, snapshot)
            print("[OK] Recorded", len(snapshot["tables"]), "tables. Keep this file private.")
            return 0
        changed = changes(before, snapshot)
        if changed:
            print("[STOP] Changed or missing tables:", json.dumps(changed), file=sys.stderr)
            return 2
        print("[OK] Counts and row digests match for all", len(snapshot["tables"]), "tables.")
        return 0
    except FileExistsError:
        print("[STOP] The reference file already exists. It was not overwritten.", file=sys.stderr)
    except Exception as error:
        print("[STOP] Could not verify continuity.", type(error).__name__,
              "Check private configuration, core, OEE, permissions and paths.", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
