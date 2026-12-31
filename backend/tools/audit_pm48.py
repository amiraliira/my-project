"""Export just the PM calendar for comparison with the private 48-week reference.

Run from the existing backend folder with the same PAK_ENV_FILE as Uvicorn.
This diagnostic works before the update on R5/R6 databases on core 13.
There are no writes to the database. The report is private.
"""
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
import argparse
import json
import os
import sys


def capture(db, year):
    from pak_maintenance import pm_calendar as cal, pm_schedule
    from pak_maintenance.pm_service import parse

    if db.config.provider != "postgresql" or db.schema_version != 13:
        raise ValueError("Requires PostgreSQL core 13")
    db.verify_schema()
    issued = defaultdict(list)
    result = []
    with db.transaction(write=False) as con:
        con.execute("SET LOCAL row_security = off")
        for r in con.query(
            "SELECT plan_id,month,week,start_utc FROM pm_weekly_occurrences "
            "WHERE persian_year=:year ORDER BY plan_id,month,week", {"year": year}
        ):
            issued[r["plan_id"]].append({
                "week": (r["month"] - 1) * 4 + r["week"],
                "date": cal.tehran_date(cal.parse_utc(r["start_utc"])).isoformat(),
            })
        for row in con.query(
            "SELECT p.id,p.template_id,p.body,p.version,p.active,p.mapping_confirmed,"
            "f.title,f.hall,f.specialty,f.mapping_status "
            "FROM pm_weekly_plans p JOIN pm_templates f ON p.template_id=f.id "
            "ORDER BY f.hall,f.title,p.id"
        ):
            plan = parse(row["body"])
            pattern = pm_schedule.year_slots(plan, year)
            rule = plan.get("recurrence") or {"mode": "annual-slots"}
            result.append({
                "template": row["template_id"], "title": row["title"], "hall": row["hall"],
                "unit": row["specialty"], "version": row["version"],
                "active": bool(row["active"]), "confirmed": bool(row["mapping_confirmed"]),
                "retired": row["mapping_status"] == "retired", "start": plan.get("startDate"),
                "unitTime": rule.get("unit", "manual"), "interval": rule.get("interval"),
                "edits": len(rule.get("overrides") or []),
                "slots": [(s["month"] - 1) * 4 + s["week"] for s in pattern],
                "issued": issued[row["id"]],
            })
    return {"format": "PAK-PM48-status-v1", "year": year, "plans": result}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--year", type=int)
    args = parser.parse_args()
    backend = Path.cwd().resolve()
    if not (backend / "app/main.py").is_file() or not (backend / "src/pak_maintenance").is_dir():
        parser.error("Run from the existing backend directory")
    sys.path.insert(0, str(backend))
    try:
        import app  # select the installed package without app.main or its workers
        from app.settings import load_config
        from pak_maintenance import pm_calendar as cal
        from pak_maintenance.database import Database
        config = load_config()
        year = args.year if args.year is not None else cal.to_persian(cal.tehran_date(datetime.now(timezone.utc)))[0]
        if not 1300 <= year <= 1600:
            parser.error("Persian year must be 1300..1600")
        folder = Path.home() / "Desktop" / "PAK-data"
        if not folder.is_dir() or folder.resolve() != folder or folder.is_relative_to(backend):
            parser.error("Expected the private ~/Desktop/PAK-data directory")
        report = capture(Database(config.database), year)
        path = folder / ("PM48-status-" + str(year) + "-" + datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ") + ".json")
        payload = json.dumps(report, ensure_ascii=False, separators=(",", ":"))
        with os.fdopen(os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), "w", encoding="utf-8") as out:
            out.write(payload)
        print("[OK] Read-only PM snapshot", len(report["plans"]), "plans. Keep private:", path)
    except Exception as exc:
        print("[STOP]", type(exc).__name__, "Check runtime, protected configuration and database.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
