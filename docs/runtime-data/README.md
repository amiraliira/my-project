# Runtime data

[Start](../../README.md) · [Update procedure](../../deploy/README.md) · [Backend](../../backend/README.md) · [Database and backups](../../backend/schema/README.md)

Runtime data stays outside source and the public UI. Source replacement must preserve these locations:

```text
~/Desktop/PAK-data/
  backend.env                 private active configuration
  seed/
    pm-import.json            original PM import metadata
    pm-originals/             original documents, named by SHA-256 and extension
  backups/                    native database backups
  logs/
    uvicorn.log
    uvicorn.pid
```

| Data | Authority and preservation |
| --- | --- |
| Users, password hashes, reports, parts, PM plans/revisions and OEE sheets | Existing PostgreSQL database; preserve and verify a current native backup |
| Connection settings and selected data paths | The existing private configuration; keep its actual values |
| Original PM metadata and DOCX/XLSX documents | The existing seed folder; keep exact filenames and bytes |
| Generated website | Nginx `UI/`; back it up for coordinated rollback, but it contains no authoritative business records |

## Preserve rc12 data when updating to rc13

The rc13 revision-6 source contains no replacement company database, real credentials or PM originals. Keep the working database and private files; use the [deployment gates](../../deploy/README.md#update-the-working-installation) for the coordinated update.

1. Identify the configuration actually selected by the old process, including any `PAK_ENV_FILE` and exported overrides. Preserve that file and its approved settings. `backend.env` is **not** discovered automatically: select its absolute path explicitly. With no `PAK_ENV_FILE`, the legacy fallback is the active backend's `.env`.
2. Before replacing an active backend folder containing `.env`, preserve a protected copy outside that source folder. Do not replace it with `.env.example`, reset an existing database password or print/upload the file. Follow the [configuration procedure](../../backend/README.md#2-select-the-private-configuration).
3. Preserve the actual complete seed parent, backups, required TLS CA files and logs outside source/public UI. The example paths above are a layout, not proof that those private files exist; retain another working location when that is what the selected configuration uses.
4. Stop PAK writers and complete the [native PostgreSQL backup and isolated restore rehearsal](../../backend/schema/README.md#2-back-up-the-current-database). A current database dump and the matching external files are both required for recovery.
5. After the required core upgrade and matching backend/UI update, compare the recorded preservation checks and test an authenticated PM-original download. Keep the old source/UI and private recovery materials until the operator accepts the update.

Existing users/password hashes, reports and categories, issued identities, PM edits/assignments/archives, parts and installed OEE v1 data remain in PostgreSQL. Copying source or original documents does not transfer responsibility to Mehrabi/Energy, recreate those records or activate OEE. Do not rerun initial imports or restore an old baseline to make the new source start.

## Configure the seed path

In the selected private file:

```dotenv
PAK_PM_SEED_DIR=~/Desktop/PAK-data/seed
PAK_BACKUP_DIR=~/Desktop/PAK-data/backups
```

Only these two settings expand leading `~/`, using the Uvicorn account's home. The seed setting points to the parent containing both required items, not to `pm-originals/` alone. Preserve another working path if that is where the real files live.

Use the actual configured seed parent when it differs from the example, then check:

```sh
test -r "$HOME/Desktop/PAK-data/seed/pm-import.json"
test -d "$HOME/Desktop/PAK-data/seed/pm-originals"
find "$HOME/Desktop/PAK-data/seed/pm-originals" -maxdepth 1 -type f | wc -l
```

An empty `seed/` directory does not satisfy this requirement. Compare files with the preserved installation's actual metadata and backup; a fixed historical document count cannot prove the current set is complete.

Select the same private file for the new backend and run its local preflight:

```sh
cd "$HOME/Desktop/PAK-Project/backend"
export PAK_ENV_FILE="$HOME/Desktop/PAK-data/backend.env"
python -B tools/check_installation.py --config
```

Expect the intended configuration path, override names and valid seed paths. This check opens no database and validates path presence, not every original document's contents. Do not `source` the environment file. **STOP** if the selected private file or either required seed item is missing; creating an empty placeholder is not recovery.

## Recover missing documents

First locate the existing files:

```sh
find "$HOME" -type f -name 'pm-import.json' -print 2>/dev/null
find "$HOME" -type d -name 'pm-originals' -print 2>/dev/null
```

If they exist elsewhere, select that complete parent folder in the private configuration or copy the existing metadata and originals together. If they are absent, recover them from the preserved original-data backup. A separately supplied original-PM archive can restore original documents; it is not a current database backup.

If recovering from a separately preserved archive, inspect its directory listing first and extract into a new private staging folder. Verify that the intended seed parent contains `pm-import.json` and `pm-originals/`, then restore only missing matching files without overwriting the current set. Do not assume an old archive filename or directory layout exists on the host.

For the example layout, the final parent is `~/Desktop/PAK-data/seed`, not a doubly nested `PAK-data/PAK-data/seed`. Never rename hash-based originals to form titles or edit their bytes; authenticated downloads verify their SHA-256. Old Windows paths inside metadata record provenance and do not need to exist on Linux.

Do not stage/import PM again merely to repair a missing filesystem path. Current template edits, issued work, assignments and password hashes remain in PostgreSQL. Copying original files does not apply a database import or change those records.

## Preserve the full installation

Keep a verified database dump, active private configuration, complete PM seed, any required TLS CA files, and the matching source/UI release identifiers. A database dump alone cannot recover missing original documents. Keep these private items outside GitHub and outside `/home/pak/Desktop/UI`.

Preserve the approved values of `PAK_SCHEDULING_ENABLED` and backup settings. The flag controls legacy interval orders. Weekly PM sheets require explicit head approval. Pausing the worker preserves plans, and a source update does not authorize reactivating them. An automatic-backup setting is not a substitute for a verified pre-update dump and restore rehearsal. Record recovery paths and checks privately; do not commit environment files, original PM documents, dumps or operational logs.
