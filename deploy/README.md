# Deployment

[Start](../README.md) · [Backend runbook](../backend/README.md) · [Database](../backend/schema/README.md) · [Frontend](../frontend/README.md) · [Runtime data](../docs/runtime-data/README.md)

This is the single update procedure for the reported Linux installation. An authorized operator runs these commands on that host. Examples preserve the working paths and use a separate release folder at `~/Desktop/PAK-Project`. Local tests and a GitHub commit do not establish that the company installation has been updated.

## Update the working installation

Release **2.0.0-rc.13, delivery revision 5** uses API **8**, core schema **13** and optional OEE **1**. Apply only the owner-run migrations required by the inspected schema. Deploy the backend and supplied frontend build from the same archive. Reuse the working database, private configuration, database roles and any installed OEE v1 module.

An installation already on core 12 runs only [12 to 13](../backend/schema/README.md#core-12-to-13) in gate 4.

### Updating from rc13 revision 3

Use the [seven steps below](#1-verify-the-exact-release-before-changing-the-installation). With a verified core **13**, skip all migration SQL in step 4. No new Python packages, Node installation, database resets, reimport of PM forms or OEE activation are required for this PM update. Keep the existing scheduler setting for normal operation. An existing OEE v1 installation stays in place.

Before switching the active folders, you can inspect the existing database from the extracted revision 5 source. This command works with the private configuration used by the running installation. It only reads data.

```bash
cd "$HOME/Desktop/PAK-Project/backend" &&
PAK_ENV_FILE="$HOME/Desktop/PAK-data/backend.env" "$HOME/Desktop/venv/bin/python" -B tools/diagnose_pm_setup.py --periods
```

Record the active, ready, blocked and issued counts. The first list gives the blocking reasons for each form. The second list identifies day intervals whose current execution rule differs from the original form. Some of these differences may be intentional. Run the same command after the switch, before re-enabling issuance. Compare counts while writers are paused. Keep this output private.

After the switch, confirm the `pm-year-weeks-v1` and `pm-exact-days-v1` capabilities and revision **5**. Follow [PM scheduling](../docs/features.md#schedule-a-pm-form) to review specific plans. An older backend cannot interpret day rules or per-year week edits. Before saving new rules, rollback can use the previous matched source/UI on unchanged schema 13. After saving them, pause issuance and review the changed rules on revision 5 before considering any older code. Preserve new operational records.

### Verify supervisor delivery after acceptance

During validation, leave automatic issuance paused as described in steps 5–7. When the technical head has approved the plans, confirm that the private configuration used by the running service sets `PAK_SCHEDULING_ENABLED=true`. Restore the approved settings and restart the single backend after step 7. A paused worker will not issue future visits. Keep the process running. Starting the worker can catch up visits from approved dates.

1. Run the diagnostic above and check the active count and worker setting. Compare the selected supervisor and first visit date with the approved plan.
2. On a rehearsal installation, confirm that the supervisor sees no future work in advance. On the selected Saturday, check the PM list under **در مهلت انجام**. Test a calendar-day plan on its exact date as well. If a date was missed, check the pending queue including overdue sheets. Avoid reimporting forms.
3. Restart the test backend and confirm that the same visit is still present exactly once. Record a text result, check the saved value and verify that employee grades are unaffected.

### What to install from rc12

| Item | Action |
| --- | --- |
| Backend | Transfer the complete `backend/` from this release. Reuse the working Python virtual environment and run its dependency check. |
| Frontend | Publish the supplied `frontend/dist/` after the upgraded backend passes health. Node and a frontend build are optional when using the supplied assets. |
| Database | Inspect the core marker and follow the migration table in gate 4. |
| Private files | Preserve the working database settings, PM originals, backups and logs under `PAK-data/`. |
| OEE and Nginx | Reuse a valid installed OEE v1 and the existing working proxy. |

Compared with rc12, rc13 adds Assigned Work and CM, the combined and category activity reports, personnel activity by hall, the review interface for PM responsibility and the redesigned management workspace. Revision 3 adds maintenance locations and stored report locations.

### What happens to the rc12 data

| Existing item | During this update |
| --- | --- |
| PostgreSQL database and runtime login | Continue using the same database and limited login. No replacement database, reset or initial import is part of the update. |
| Users, passwords, completed reports, grades, time and consumed parts | Retain the existing rows and password hashes. The new source does not regrade old work or convert stored prices. |
| PM templates, edits, plans, issued forms, archives and assignments | Retain their identities and history. A new responsibility review screen does not itself transfer a form or change its execution team. |
| PM original documents and metadata | Preserve the complete private seed folder separately from the database dump. Source-only downloads do not contain these documents. |
| Existing OEE v1 lines, sheets and revisions | Preserve them; skip OEE creation SQL. A missing module has its own activation procedure after the core update. |
| Database structure | Apply only the guarded migrations selected by the actual core marker. Core 10-to-11 updates PM routing guards. 11-to-12 expands the allowed work categories. 12-to-13 adds managed locations, equipment status and report location snapshots. |

The verified native backup and its isolated restore rehearsal protect recovery; the before/after inspection checks preservation while writers are stopped. Follow the [rc12 data checklist](../docs/runtime-data/README.md#preserve-rc12-data-when-updating-to-rc13) for the private files and settings. Record counts and password-hash fingerprints privately; matching counts alone do not prove every record is identical. Keep the verified backup and inspect representative historical reports, scores, PM downloads and OEE history before acceptance.

Complete the seven gates below in order. A failed gate means **STOP**: keep the working files and current database, retain the error, and resolve it before continuing. Do not combine commands from an older release guide.

### 1. Verify the exact release before changing the installation

For a packaged release, verify the supplied ZIP SHA-256 and extract its single `PAK-Project` directory into a fresh staging location. For a published Git release, record the **full 40-character Git commit SHA** agreed for this delivery and obtain that checkout. The previous revision 3 commit does not contain these changes. Keep the active backend available for the staged switch in gate 5.

For a Git checkout, inspect its identity and local changes:

```sh
cd "$HOME/Desktop/PAK-Project"
git remote -v
git rev-parse --verify HEAD
git status --porcelain
```

Expect repository `https://github.com/amiraliira/my-project`, the agreed full SHA, and no status output. For a local ZIP, record its SHA-256 and package revision. Both the checkout and the extracted ZIP use the same source verification command below.

Verify the complete release before editing it:

```sh
cd "$HOME/Desktop/PAK-Project"
python3 -B tools/verify_source.py
```

Expect exit code zero and JSON with `successful: true`, `applicationVersion: 2.0.0-rc.13` and `handoffRevision: 5`. This checks the matching frontend build as part of the delivery. **STOP** on a missing file, checksum mismatch, wrong revision or unreviewed local change; obtain a fresh complete copy of the agreed commit.

### 2. Preserve private files and identify what is running

Record the current application health, active backend/UI paths, Python environment and selected configuration path. Inspect the actual schema with the [read-only database inspection](../backend/schema/README.md#1-inspect-the-current-installation). Keep the old source, UI and dependency state available for rollback.

Preserve these private items outside the release and public UI:

- The active `~/Desktop/PAK-data/backend.env`, including its real database settings and approved scheduling/backup settings.
- The complete configured seed parent containing **both** `pm-import.json` and `pm-originals/`, with original names and bytes.
- Existing backups, required TLS CA files and logs. The database backup in gate 3 does not contain these files.

If the old backend uses `~/Desktop/backend/.env`, preserve a protected copy outside the active source and explicitly select it using `PAK_ENV_FILE` before replacing that source. Follow the [configuration procedure](../backend/README.md#2-select-the-private-configuration) and [runtime-data checks](../docs/runtime-data/README.md). Never replace real settings with `.env.example`, shell-source the environment file, or upload these private files to GitHub.

**STOP** if the active configuration, real PM files, database identity or recoverable old installation cannot be identified.

### 3. Stop writers, back up, and prove the backup restores

Stop the foreground backend with Ctrl+C, or inspect and stop the recorded detached PID using the [backend runbook](../backend/README.md#5-run-detached-and-inspect-logs). Stop all other PAK writers and schedulers for the maintenance window. Keep PostgreSQL and the existing Nginx running.

Complete the [native backup and isolated restore rehearsal](../backend/schema/README.md#2-back-up-the-current-database) in the extracted release's `backend/` folder. Keep the same terminal open so its backup-path variables remain available. Never restore the rehearsal over the working database or point the application at it.

Expect each dump/restore command to exit zero, a nonempty readable archive, and matching core/OEE markers, recorded row counts, account count and password-hash fingerprint in the restored target. **STOP** if any writer remains active, backup/restore fails or preservation checks differ. A filename or successful archive listing alone does not prove a restorable backup.

### 4. Upgrade only the inspected core schema

With writers still stopped, the schema owner follows the [versioned migration steps](../backend/schema/README.md#3-apply-only-the-required-migrations). Use the database inspected and backed up above, with the owner account for maintenance and the separate limited account for application runtime.

| Inspected core marker | Run | Required result |
| --- | --- | --- |
| Exactly one row `10` | 10-to-11, 11-to-12, then 12-to-13 | Verify each marker in order |
| Exactly one row `11` | 11-to-12, then 12-to-13 | Verify each marker in order |
| Exactly one row `12` | `postgresql-upgrade-12-to-13.sql` | Exactly one row `13` |
| Exactly one row `13` | Verify the complete schema/runtime contract | Core verification passes |
| `8` or `9` | Use the database guide's older-version appendix to reach `10` first | Check each committed marker before the next step |
| Missing, multiple or any other marker | No migration | **STOP** and investigate |

Expect each required script to exit zero. Repeat the [preservation inspection](../backend/schema/README.md#4-verify-preservation-before-restarting): existing business counts, accounts/password fingerprint and installed OEE marker must remain consistent. **STOP** after any error; inspect the actual marker before retrying. Do not create a marker, initialize a replacement database or activate OEE to bypass a core error.

### 5. Switch one complete backend and check its configuration

After the previous gates pass, stage a complete backend copy before switching the active folder. Use the same Linux terminal for both blocks.

```sh
PAK_UPDATE_STAMP=$(date +%Y%m%d-%H%M%S)
PAK_NEW_BACKEND="$HOME/Desktop/backend-stage-$PAK_UPDATE_STAMP"
PAK_OLD_BACKEND="$HOME/Desktop/backend-before-$PAK_UPDATE_STAMP"
test ! -e "$PAK_NEW_BACKEND" && test ! -e "$PAK_OLD_BACKEND" &&
  cp -a "$HOME/Desktop/PAK-Project/backend" "$PAK_NEW_BACKEND" &&
  test -f "$PAK_NEW_BACKEND/src/pak_maintenance/__init__.py"
```

Continue only if that check succeeds:

```sh
mv "$HOME/Desktop/backend" "$PAK_OLD_BACKEND" &&
  mv "$PAK_NEW_BACKEND" "$HOME/Desktop/backend"
```

The old source is preserved. Keep the private runtime directory outside both source folders. Activate the existing environment, select the preserved configuration, install this release's pinned dependencies if needed, then run the [local preflight](../backend/README.md#3-run-the-local-preflight):

```sh
source "$HOME/Desktop/venv/bin/activate"
cd "$HOME/Desktop/backend"
export PAK_ENV_FILE="$HOME/Desktop/PAK-data/backend.env"
export PAK_SCHEDULING_ENABLED=false
export PAK_AUTOMATIC_BACKUP_ENABLED=false
python -m pip install -r requirements.txt
python -m pip check
python -B tools/check_installation.py --config
```

Use the actual preserved paths when they differ. The two temporary process overrides keep PM scheduling and automatic backups stopped during validation; leave the approved values in the private file intact. Expect no broken pip requirements, source version `2.0.0rc13`, the new backend package path, the correct private configuration source and valid seed paths. Review other exported override names; a stale shell variable can override a corrected file. This check does not connect to PostgreSQL. **STOP** on import, dependency, configuration or seed-path errors. For missing `__version__`, restore the complete matching backend with its real `src/pak_maintenance/__init__.py`; do not create an empty file or invent a version.

### 6. Start manually, check health, then publish the matching UI

From that same terminal, start the intended backend in the foreground:

```sh
python -m uvicorn app.main:app --host 127.0.0.1 --port 5187 --workers 1 --no-proxy-headers
```

Expect `Application startup complete`. In another terminal, probe the backend using the configured HTTP public origin and the forwarding metadata required by this release's proxy adapter:

```sh
curl --fail --show-error \
  -H 'Host: 192.168.12.92' \
  -H 'X-Forwarded-Proto: http' \
  -H 'X-Forwarded-For: 127.0.0.1' \
  http://127.0.0.1:5187/api/health
```

If the existing public origin uses HTTPS or another host, use that configured host and scheme in this diagnostic. Expect HTTP 200 JSON with `version: 2.0.0rc13`, `packageRevision: 5`, `apiVersion: 8`, `schemaVersion: 13`, and capabilities `pm-year-weeks-v1`, `pm-exact-days-v1`, `personnel-activity-drilldown` and `pm-routing-review`.

After this passes, back up the existing UI and [publish this same release's supplied `frontend/dist/`](#publish-a-changed-frontend). Reuse the working proxy. From a client computer, check its public route:

```sh
curl --fail --show-error http://192.168.12.92/api/health
```

Expect the same health contract through the public route and the matching rc13 frontend after reloading. **STOP** on startup failure, non-JSON health, an unexpected contract or a mismatched UI. Keep normal users and other writers out until acceptance. For a detached process, first stop the foreground process, then use the [single detached-run procedure](../backend/README.md#5-run-detached-and-inspect-logs).

### 7. Accept the workflows and record what was actually checked

First rehearse writes using generated data in a separate test installation. On the company installation, inspect existing records and downloads; perform real edits, transfers, imports or activation only through the operator's approved workflow.

| Check | Expected behavior |
| --- | --- |
| Existing account and history | Existing login works; historical reports/categories and PM originals remain readable |
| Supervisor's own report | No self-awarded supervisor grade; the head can grade from `0` to `9` |
| Eligible teammates and review | Authorized teammate grades accept `0` to `3`, including zero; permitted time/part corrections and direct approval retain evidence |
| Categories and charts | CM requires equipment; Assigned Work accepts a hall; category/date filters and clickable chart details agree with their reports |
| Personnel activity | A person, then a hall, opens reports for the chosen period with matching participation minutes |
| PM scheduling | Check both 15 and 45 days, the first date, manual weeks, single-year changes, calendar consent for mixed forms and the setup count after reloading. Check a lubrication result on the test database. |
| PM ownership and forms | Review Abbaspour's actual assignments before selecting Mehrabi/Energy; review future plans and untouched open forms separately; test adding/removing activities and PDF export |
| Parts import | A synthetic XLSX preview preserves exact codes and rial prices; apply only a reviewed test import in the isolated installation |
| Optional OEE | Planner can define lines and enter sheets; head can read reports; CIP/nontechnical time remains part of run time; final reports use final sheets and preserve history |

OEE activation is a **separate** [owner-run procedure](../backend/oee/README.md). A working version-1 module needs no reinstall. If it is absent, report OEE as unavailable until its own backup, activation and role checks pass; changing a setting or passing core health does not prove OEE is active. Do not claim actual PM reassignment, company-server OEE activation or production acceptance from local tests.

Record the delivered checksum or full commit SHA, version/revision, backup paths, before/after core/OEE markers, health results, tested roles/workflows and remaining failures or untested items. After acceptance, stop the validation process. In the same selected environment, remove only these temporary overrides so the preserved private file supplies its approved values:

```sh
unset PAK_SCHEDULING_ENABLED PAK_AUTOMATIC_BACKUP_ENABLED
python -B tools/check_installation.py --config
```

Confirm the intended scheduling and backup settings, then restart exactly one backend using the foreground command in gate 6 or the linked detached-run procedure. Repeat both health checks before releasing normal users and other writers. If this installation intentionally obtains these settings from process variables instead of the private file, restore the previously recorded approved values explicitly before restarting.

## If a gate fails

Keep the error, current data, old source/UI and verified backup. Use the decision below before retrying:

| Point of failure | Decision |
| --- | --- |
| Source verification or private files, before SQL | Keep the working installation; obtain the complete correct source or recover the missing private materials |
| Backup or restore rehearsal | Keep writers stopped; make a verified backup before any migration |
| Migration | Inspect the committed marker and SQL error; do not assume earlier steps rolled back or rerun initialization |
| Backend import/configuration | Use the backend runbook; SQL and broader database grants do not repair missing source or a wrong configuration path |
| Backend succeeds, public route/UI fails | Inspect the existing proxy, document root and cache; keep backend/UI versions coordinated |
| Rollback after a committed migration | An older backend requires its matching schema: rehearse a restore into an isolated target, verify the old source/dependencies/UI with it, then review an explicit switch |
| New business data exists after the update | Preserve it and plan reconciliation; an old backup must not overwrite later work |

There is no automatic schema downgrade. Do not drop the current database, reset passwords or import an old PM baseline as a recovery shortcut.

## Install on a new host from a verified backup

Use a separate Linux host or test environment with Python 3.12 or later, a PostgreSQL 17 or newer instance, and the Nginx layout below. Use a verified PAK database backup and the matching private PM originals as your starting data.

1. Extract and verify the release as in step 1. Install the complete backend into the new host's active `backend/` folder.
2. Have the database owner restore into a new database. Follow the isolated-restore commands in the [database guide](../backend/schema/README.md#2-back-up-the-current-database). Use the new target name throughout and compare the restored row counts with the backup inspection.
3. Point the new installation's private settings at the restored database and its limited runtime role. A rehearsed restore with `--no-privileges` requires the [runtime grants](../backend/schema/README.md#runtime-database-role) before startup. Use the OEE permissions instructions only for databases that already contain that module.
4. Check the restored schema marker, then follow the required versioned migrations. Place the matching PM metadata and originals in the [private runtime folder](../docs/runtime-data/README.md).
5. Create the virtual environment and install the pinned dependencies using the [backend guide](../backend/README.md#1-activate-the-environment). Start Uvicorn, check direct health, publish the supplied frontend, configure the proxy and repeat acceptance.

## Nginx setup or recovery

Reuse the existing working proxy for this update. For a new site or a broken proxy, use the following topology.

| Component | Address or path |
| --- | --- |
| Browser / Nginx | `http://192.168.12.92` |
| Uvicorn, on the same host | `127.0.0.1:5187` |
| Docker-published PostgreSQL | `127.0.0.1:5432` from the Uvicorn host |
| Nginx document root | `/home/pak/Desktop/UI` |

Back up the installed configuration before editing. Use either the complete [Nginx example](nginx/nginx.conf) or add the full [API location example](nginx/api-location.example.conf) inside the existing frontend `server {}`. Do not add duplicate `http`/`server` wrappers.

Required behavior:

- `proxy_pass http://127.0.0.1:5187;` retains `/api/...`; no trailing URI slash.
- `^~ /api/` prevents asset regular expressions from intercepting API downloads.
- API errors remain API responses; `proxy_intercept_errors off` and no server-wide SPA error rewrite.
- SPA fallback belongs in frontend `location /` only.
- Ordinary API upload limit is 1 MiB; `/api/parts/import/` uses 8 MiB.
- `index.html`, service worker and manifest are refreshed; hashed assets may be cached.
- PM originals, private settings and database backups remain outside the public document root.

Validate as the account authorized to manage Nginx:

```sh
sudo nginx -t
```

Only after a successful syntax test, reload with the host's existing process-management method, for example:

```sh
sudo systemctl reload nginx
```

Do not start a second Nginx instance.

## Publish a changed frontend

The release includes a matching prebuilt UI. Publish it after backend health and schema checks pass. If editing the frontend, first rebuild and verify it using the [frontend guide](../frontend/README.md). Back up the existing UI, then copy the built contents:

```sh
cp -a "$HOME/Desktop/UI" "$HOME/Desktop/UI-before-$(date +%Y%m%d-%H%M%S)"
cp -a "$HOME/Desktop/PAK-Project/frontend/dist/." "$HOME/Desktop/UI/"
```

Nginx expects `UI/index.html`, not `UI/dist/index.html`. Keep the backup during acceptance. Old hashed assets may remain temporarily for existing browser tabs.

## Diagnose the route

```sh
curl -i -H 'Host: 192.168.12.92' -H 'X-Forwarded-Proto: http' -H 'X-Forwarded-For: 127.0.0.1' http://127.0.0.1:5187/api/health
curl -i http://192.168.12.92/api/health
```

| Observation | First place to investigate |
| --- | --- |
| Direct request fails | Backend startup and `~/Desktop/PAK-data/logs/uvicorn.log` |
| Direct request works, public request is 502 | Nginx upstream and error log |
| Public health returns HTML | API locations and SPA fallback |
| Health is correct, browser uses an older client | Published build, document root and browser service worker/cache |
| Schema/role validation fails | The database guide and selected configuration; do not initialize a new database |
