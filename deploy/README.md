# Deployment

[Start](../README.md) · [Backend runbook](../backend/README.md) · [Database](../backend/schema/README.md) · [Frontend](../frontend/README.md) · [Runtime data](../docs/runtime-data/README.md)

This is the single update procedure for the reported Linux installation. An authorized operator runs these commands on that host. Examples preserve the working paths and use a separate release folder at `~/Desktop/PAK-Project`. Local tests and a GitHub commit do not establish that the company installation has been updated.

## Assisted Linux update

This release targets a single Uvicorn worker on core 13. The Linux user is `pak`. Expected paths are `~/Desktop/backend`, `~/Desktop/UI`, `~/Desktop/venv` and `~/Desktop/PAK-data`. Nginx serves port 80 and the database runs in the local Docker container `FanipakDB`. Keep automatic scheduling disabled.

### Windows package

Open **PAK-Deploy-v4.exe** from the separately supplied Windows package. It embeds the tested development snapshot and displays its short Git commit. It never follows future pushes. Check the displayed revision and server with IT. Keep the OEE installation option off when OEE 1 is already installed. The launcher asks for the SSH password when transferring and when starting verification. Do not paste it into a log.

Choose **انتقال و بررسی** first. The script matches the running listener and effective settings with an existing configuration file. If the recorded PID is stale it verifies the actual Uvicorn process. It refuses ambiguous listeners and conflicting files. Leave the previous installation untouched on a failed check. Choosing cancel or letting the confirmation expire leaves the running service in place.

Only during an approved maintenance window, with writers paused, choose **تأیید و نصب**. The launcher checks again, stops the verified service and tests a new backup by restoring it in isolation. It tests the candidate on port 5188 before switching the application and checking Nginx. Retain the backup and old folders. Review the deployment log and test authentication, existing PM records, OEE and an authorized correction before reopening writes. An interrupted connection after confirmation needs manual status verification before retry.

### Linux script

Use this as an alternative to the Windows package. The script checks the current tip of `refs/heads/develop` in `amiraliira/my-project` against the reviewed SHA. If the branch changes, review the new commit before proceeding. `main` is the historical installation baseline. A Git checkout of that branch alone cannot undo later data changes.

1. Copy the reviewed `deploy.sh` to `~/Desktop/deploy.sh`. Get the full 40-character commit ID from the approved release in [my-project/develop](https://github.com/amiraliira/my-project/tree/develop). Enter the same ID for both steps in the same terminal.

```bash
cd "$HOME/Desktop"
read -r -p "Approved release commit SHA > " PAK_COMMIT
bash deploy.sh --check --git "$PAK_COMMIT"
```

2. Stop on any error. The preflight checks the files, dependencies, service identity, database, Nginx and validation port. It does not test a restore. Allow space for a full dump, temporary restore and previous release. Docker must be able to run a temporary offline instance of the same official PostgreSQL image and use the local admin socket for a backup. Keep all other writers and users out during the maintenance window. Once the preflight passes, run the update.

```bash
bash deploy.sh --apply --git "$PAK_COMMIT"
```

For a trusted complete local package, omit `--git "$PAK_COMMIT"` from both commands. The default source is `~/Desktop/PAK-Project`. Keep the script outside any active backend or UI folder.

3. Wait for the success message and perform the [acceptance checks](#7-accept-the-workflows-and-record-what-was-actually-checked) before reopening access. The script stops the verified service, backs up the database, checks an isolated restore and tests the new backend on port 5188 before switching both folders. It checks the public proxy and puts the previous software back on a handled cutover failure. It never restores over the live database or imports seed files. OEE installation requires the [explicit option](#enable-oee-during-deployment). For an older schema use the manual instructions below.

4. Keep the private run folder under `~/Desktop/PAK-data/deployments`. In a power loss or unsuccessful automatic recovery, keep access closed and follow [the recovery procedure](#if-a-gate-fails) with the matching `previous-backend` and `previous-UI` directories from the same run. A Git branch preserves code only. Check data compatibility before returning to an older release.

### Enable OEE during deployment

Use the reviewed script from this release. For a local checkout, extract the complete project into an unused `~/Desktop/PAK-Project` directory. Run this pair instead of the standard update pair. The first command only checks the installation. For Git, add `--git "$PAK_COMMIT"` to both commands using the same reviewed commit. Keep users and other writers out for the second command.

```bash
cd "$HOME/Desktop/PAK-Project"
bash deploy.sh --check --enable-oee
```

After a successful check and during the maintenance window, run the update once.

```bash
bash deploy.sh --apply --enable-oee
```

The script skips a healthy OEE module and stops on a partial installation or incorrect privileges. If the module is absent it tests a backup, installs the four tables, evidence guards and limited permissions in one owner transaction, then verifies all 33 original tables and the new module. A software rollback keeps a successfully committed OEE installation. Never drop the tables for a retry.

Expect `OEE v1 ready` and `Deployment passed`. Zero active lines is normal on first use. In this development version the planner (**کارشناس نت**) and technical head (**رئیس فنی**) can both open **کارکرد خطوط و OEE** and choose **تعریف خط جدید** or **ورود از اکسل**. See the [entry and reporting guide](../backend/oee/README.md#4-start-the-application-and-use-oee). If verification fails, follow [the diagnostic procedure](../backend/oee/README.md#diagnose-before-activating-anything).

## Existing rc13 installation

Use this route if the current database already has **core 13**. Deploy the backend and web build from the same **R7-OEE.1** package. It requires no schema migration, data import or password change. It preserves saved PM rules, annual exceptions and issued work. Keep the optional `PM48-reference.json` private on the operator's computer. A local rehearsal with synthetic records cannot establish the state of your server.

Stop any external scheduled command or old worker that issues PM sheets before switching. In this patch, plan activation and weekly release are independent. Do not reactivate existing plans. No recurring server command is needed. A rollback to a previous version can resume bulk dispatch, so keep its worker disabled and avoid activation until reviewed.

1. [Verify the release](#1-verify-the-exact-release-before-changing-the-installation) and [check the existing installation](#2-preserve-private-files-and-identify-what-is-running). Keep the old code, UI, environment file, PM originals and backup directory intact.
2. [Stop writers and verify the backup](#3-stop-writers-back-up-and-prove-the-backup-restores). Leave the database running. Keep users out until the comparison is complete.
3. [Confirm the core and record a baseline](#4-upgrade-only-the-inspected-core-schema). For core 13, skip all migration SQL.
4. [Switch the complete backend](#5-switch-one-complete-backend-and-check-its-configuration). Keep automatic backups and scheduling paused in the validation process only.
5. [Start and compare](#6-start-manually-check-health-then-publish-the-matching-ui). Compare the database before login, edits or re-enabling workers. Publish the matching UI only after the comparison passes.
6. [Confirm normal operation](#7-accept-the-workflows-and-record-what-was-actually-checked) and restore the original worker settings. [Rollback guidance](#if-a-gate-fails) covers failed checks.

The commands assume the previously reported Linux paths, `FanipakDB`, `pak_maintenance` and an existing runtime role. Check the actual environment first. Never run these instructions in Windows PowerShell or on a workstation pointing to production. Keep one Bash terminal for steps 1–5. Use a second terminal for Uvicorn in steps 6 and 7. Run blocks in order and stop on any unexpected output.

## Update the working installation

Release **2.0.0-rc.13, delivery revision 7** uses API **8**, core schema **13** and optional OEE **1**. Apply only the owner-run migrations required by the inspected schema. Deploy the backend and supplied frontend build from the same archive. Reuse the working database, private configuration, database roles and any installed OEE v1 module.

An installation already on core 12 runs only [12 to 13](../backend/schema/README.md#core-12-to-13) in gate 4.

### Updating from rc13 revision 3

Use the [seven steps below](#1-verify-the-exact-release-before-changing-the-installation). With a verified core **13**, skip all migration SQL in step 4. No new Python packages, Node installation, database resets, reimport of PM forms or OEE activation are required for this update. Keep the legacy scheduler off for this manual workflow. An existing OEE v1 installation stays in place.

Before switching the active folders, you can inspect the existing database from the extracted revision 7 source. This command works with the private configuration used by the running installation. It only reads data.

```bash
cd "$HOME/Desktop/PAK-Project/backend" &&
PAK_ENV_FILE="$HOME/Desktop/PAK-data/backend.env" "$HOME/Desktop/venv/bin/python" -B tools/diagnose_pm_setup.py --periods
```

Record the active, ready, blocked and issued counts. The first list gives the blocking reasons for each form. The second flags day labels whose saved rules differ from the expected planning intervals. A legacy 15-day rule, for example, needs review against the two-week preset. A manual schedule can appear here even if its weeks are correct. Review these entries individually. Run the same command after the switch, before re-enabling issuance. Compare counts while writers are paused. Keep this output private.

After the switch, confirm the `oee-machine-entry-v1`, `pm-substitute-approval-v1`, `pm-manual-weekly-release-v1`, `pm-completed-week-archive-v1`, `pm-year-weeks-v1` and `pm-exact-days-v1` capabilities and revision **7**. Follow [PM scheduling](../docs/features.md#schedule-a-pm-form) to review specific plans. An older backend cannot interpret day rules or per-year week edits. Before saving new rules, rollback can use the previous matched source/UI on unchanged schema 13. After saving them, pause issuance and review the changed rules on revision 7 before considering any older code. Preserve new operational records.

### Verify supervisor delivery after acceptance

Weekly PM sheets require head approval. Keep the legacy interval worker disabled for manual operation. No weekly server command or adjustment of the original activation date is required.

1. Check the original plan count, supervisor and scheduled dates in the rehearsal system.
2. As the technical head, open **صدور هفتگی PM**. Confirm that future visits cannot be sent early. Select just one eligible sheet, inspect it and confirm dispatch. Check that the selected supervisor sees it under **در مهلت انجام** if the deadline has not passed. Inspect earlier weeks separately.
3. Restart the test backend. Confirm the selected sheet exists exactly once and unselected visits remain in the head's queue. Submit a text result, complete approvals and check the filled sheet under its scheduled week in the archive.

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

Use one source, either the supplied ZIP or a verified release commit. For a published Git release, record the **full 40-character Git commit SHA** agreed for this delivery and obtain that checkout. Earlier revisions do not contain the new checks. Keep the active backend available for the staged switch in gate 5.

For this ZIP, place `PAK-rc13-R6.zip` and `SHA256SUMS.txt` together in a fresh directory. Compare the digest against the one communicated separately for this delivery. In that directory, run the following block. It requires a vacant staging path and leaves the running backend untouched.

```bash
sha256sum -c SHA256SUMS.txt &&
test ! -e "$HOME/Desktop/PAK-Project" &&
python3 -m zipfile -e PAK-rc13-R6.zip "$HOME/Desktop" &&
test -f "$HOME/Desktop/PAK-Project/RELEASE.json"
```

If the staging path already exists, preserve the old folder and choose a different empty staging path consistently throughout the instructions. For this ZIP skip the Git commands below and go directly to the source verification command.

For a Git checkout, inspect its identity and local changes.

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

Expect exit code zero and JSON with `successful: true`, `applicationVersion: 2.0.0-rc.13` and `handoffRevision: 6`. This checks the matching frontend build as part of the delivery. **STOP** on a missing file, checksum mismatch, wrong revision or unreviewed local change; obtain a fresh complete copy of the agreed commit.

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

#### Capture the comparison reference

Once core 13 is verified, keep writes paused. On an earlier core, use the preservation checks for the migration first. This tool compares **two core-13 states**. It cannot validate a cross-schema conversion.

From the staged backend in your first terminal, run the preflight with the same private configuration as the working installation.

```bash
cd "$HOME/Desktop/PAK-Project/backend" &&
source "$HOME/Desktop/venv/bin/activate" &&
export PAK_ENV_FILE="$HOME/Desktop/PAK-data/backend.env" &&
python -B tools/check_installation.py --config
```

```bash
python -B tools/check_database.py
```

Confirm the intended database name, host, user and **one marker 13**. Full core verification must pass. The diagnostic may exit 2 with `oee-missing` if OEE was never installed. Proceed only if this matches the prior installation. Stop on a missing previously installed module, partial installation or incorrect permissions. Do not initialize a database or rerun seed files.

```bash
umask 077
PAK_CHECK_DIR=$(mktemp -d "$HOME/Desktop/PAK-data/backups/rc13-r6.XXXXXXXX") &&
PAK_REFERENCE="$PAK_CHECK_DIR/before.json" &&
printf 'Keep this path for step 6 %s\n' "$PAK_REFERENCE" &&
python -B tools/check_continuity.py --record "$PAK_REFERENCE"
```

Expect 33 tables for the core, or 37 with OEE v1. The check reads all rows, including account verifiers, sessions, PM records and consumption history, in one read-only transaction. The private file contains format and core versions, table names, counts and table digests. The check stops if row security filters the runtime account. Resolve the cause without granting administrative privileges. The check can take time on a large installation. Never commit this file or substitute it for the backup. A new reference must never overwrite a failed comparison.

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
test -f "$HOME/Desktop/backend/app/main.py" &&
  test ! -e "$PAK_OLD_BACKEND" &&
  mv -T "$HOME/Desktop/backend" "$PAK_OLD_BACKEND" &&
  mv -T "$PAK_NEW_BACKEND" "$HOME/Desktop/backend"
```

The old source is preserved. Keep the private runtime directory outside both source folders. Activate the existing environment, select the preserved configuration, check this release's pinned dependencies, then run the [local preflight](../backend/README.md#3-run-the-local-preflight):

```sh
source "$HOME/Desktop/venv/bin/activate"
cd "$HOME/Desktop/backend"
export PAK_ENV_FILE="$HOME/Desktop/PAK-data/backend.env"
export PAK_SCHEDULING_ENABLED=false
export PAK_AUTOMATIC_BACKUP_ENABLED=false
python -m pip check
python -B tools/check_installation.py --config
```

Use the actual preserved paths when they differ. The two temporary process overrides keep PM scheduling and automatic backups stopped during validation; leave the approved values in the private file intact. Expect no broken pip requirements, source version `2.0.0rc13`, the new backend package path, the correct private configuration source and valid seed paths. Review other exported override names; a stale shell variable can override a corrected file. This check does not connect to PostgreSQL. **STOP** on import, dependency, configuration or seed-path errors. For missing `__version__`, restore the complete matching backend with its real `src/pak_maintenance/__init__.py`; do not create an empty file or invent a version.

### 6. Start manually, check health, then publish the matching UI

In a second Bash terminal, use the same private configuration file and virtual environment. Leave the normal service on **5187 stopped**. Use **5188** only if it is free and no proxy or other client points to it. Otherwise choose a free loopback port and adjust the probes as well. This prevents background requests from changing sessions during comparison.

```bash
cd "$HOME/Desktop/backend" &&
source "$HOME/Desktop/venv/bin/activate" &&
export PAK_ENV_FILE="$HOME/Desktop/PAK-data/backend.env" &&
export PAK_SCHEDULING_ENABLED=false PAK_AUTOMATIC_BACKUP_ENABLED=false &&
python -B tools/check_installation.py --config &&
python -B tools/check_database.py
```

Check the configuration path, host, port, database name, login, markers and any environment overrides against step 4. Both worker flags must read **disabled**. Resolve unexpected overrides before proceeding. The same previously confirmed absent OEE module can still return exit 2. Every other error is a stop condition.

Start one foreground validation process in this second terminal.

```bash
python -m uvicorn app.main:app --host 127.0.0.1 --port 5188 --workers 1 --no-proxy-headers
```

#### Verify the same data after startup

Wait for `Application startup complete`. From the first terminal, check the private validation port using the configured public host and scheme. Substitute the approved origin if it differs.

```bash
for endpoint in health ready; do
  curl -fsS --max-time 12 \
    -H 'Host: 192.168.12.92' \
    -H 'X-Forwarded-Proto: http' \
    -H 'X-Forwarded-For: 127.0.0.1' \
    "http://127.0.0.1:5188/api/$endpoint" || break
  printf '\n'
done
```

Expect **both** HTTP 200 responses. Health must identify `version: 2.0.0rc13`, `packageRevision: 7`, `apiVersion: 8`, `schemaVersion: 13` and capabilities `pm-manual-weekly-release-v1`, `pm-completed-week-archive-v1`, `pm-company-calendar-48-v1`, `pm-year-weeks-v1`, `pm-exact-days-v1`, `personnel-activity-drilldown` and `pm-routing-review`. Readiness must return `{"status":"ready"}`. A 503 means the instance cannot currently verify its core database. Check connectivity, permissions, timeouts and the core marker before continuing.

Use the reference created in step 4. A login can already change sessions and audit history.

```bash
cd "$HOME/Desktop/backend" &&
test -f "$PAK_REFERENCE" &&
python -B tools/check_continuity.py --compare "$PAK_REFERENCE"
```

Require exit 0 and matching counts and digests for every table. Exit 2 lists differences, including changes within the same row count. Exit 1 indicates an incomplete check. On either result keep users out, preserve the reference and investigate. If the variable was lost, select the exact previously recorded path, without recreating it.

After a match, stop the test process in the second terminal with Ctrl+C. In the first terminal [publish the matching UI](#publish-a-changed-frontend). Keep normal access restricted to the operator until acceptance. In the second terminal, keep both temporary overrides and start the same code on the existing Nginx upstream port.

```bash
python -m uvicorn app.main:app --host 127.0.0.1 --port 5187 --workers 1 --no-proxy-headers
```

Check the existing proxy from the first terminal.

```bash
curl -fsS --max-time 12 http://192.168.12.92/api/health &&
curl -fsS --max-time 12 http://192.168.12.92/api/ready
```

Expect the same contract and matching UI after reload. Stop on non-JSON responses, a different revision or any failed check.

### 7. Accept the workflows and record what was actually checked

First rehearse writes using generated data in a separate test installation. On the company installation, inspect existing records and downloads; perform real edits, transfers, imports or activation only through the operator's approved workflow.

| Check | Expected behavior |
| --- | --- |
| Existing account and history | Existing login works; historical reports/categories and PM originals remain readable |
| Supervisor's own report | No self-awarded supervisor grade; the head can grade from `0` to `9` |
| Eligible teammates and review | Authorized teammate grades accept `0` to `3`, including zero; permitted time/part corrections and direct approval retain evidence |
| Categories and charts | CM requires equipment; Assigned Work accepts a hall; category/date filters and clickable chart details agree with their reports |
| Personnel activity | A person, then a hall, opens reports for the chosen period with matching participation minutes |
| Weekly approval | In an isolated rehearsal, select one sheet in a week with two due visits. Verify exactly one arrives for the chosen supervisor, then check the unselected sheet remains available. A repeat cannot duplicate the first order. Only the technical head can release. |
| Filled archive | Complete a test sheet through final approval. Verify the original planning week in the head and planner archives, then inspect the filled answers and print preview. |
| PM scheduling | Verify one row per form and four Saturday starts per month. On the rehearsal database, check that 15-day and 45-day presets advance two and six planning weeks. Confirm saved exact dates, annual exceptions and issued visits survive the update. Check a mixed form's calendar consent, a lubrication result and the setup count after reload. |
| PM ownership and forms | Review Abbaspour's actual assignments before selecting Mehrabi/Energy; review future plans and untouched open forms separately; test adding/removing activities and PDF export |
| Parts import | A synthetic XLSX preview preserves exact codes and rial prices; apply only a reviewed test import in the isolated installation |
| Optional OEE | Planner and head can both define lines, enter sheets and read reports. CIP and nontechnical time remain in operating time. Totals use final sheets. Existing quality and history are preserved |

OEE activation requires either [the explicit deployment option](#enable-oee-during-deployment) or the [manual owner procedure](../backend/oee/README.md). Skip installation if OEE v1 is already working. Check the actual module status and assigned role before reporting availability.

Record the delivered checksum or full commit SHA, version/revision, backup paths, before/after core/OEE markers, health results, tested roles/workflows and remaining failures or untested items. After acceptance, stop the foreground process in the second terminal with Ctrl+C. Remove the two temporary worker overrides in both terminals. In the second terminal, confirm the normal settings before starting the service.

```bash
unset PAK_SCHEDULING_ENABLED PAK_AUTOMATIC_BACKUP_ENABLED
python -B tools/check_installation.py --config &&
python -B tools/check_database.py
```

Verify the printed worker flags against the approved original settings. If they previously came from the environment, restore those specific overrides and recheck. Confirm the same connection and OEE status. If the checks pass, start **one** normal process here or use the [detached procedure](../backend/README.md#5-run-detached-and-inspect-logs).

```bash
python -m uvicorn app.main:app --host 127.0.0.1 --port 5187 --workers 1 --no-proxy-headers
```

Repeat both public probes from step 6 before releasing normal users and other writers. Keep `PAK_SCHEDULING_ENABLED=false` for manual operation. Enabling this flag can start the separate legacy interval-order worker. The weekly queue works while it is off. Never run old bulk-issuance commands or old worker processes alongside this build.

## If a gate fails

For a core 13 code switch with no migration, stop any running test process with Ctrl+C in the second terminal. Leave writers paused. In the first terminal, verify the recorded old folder and preserve the failed release separately. If the second move in step 5 failed, restore the original folder into the vacant path instead of moving a missing directory. The following block assumes the new backend is already in place and the older folder is intact.

```bash
cd "$HOME/Desktop" &&
test -n "$PAK_UPDATE_STAMP" &&
test "$PAK_OLD_BACKEND" = "$HOME/Desktop/backend-before-$PAK_UPDATE_STAMP" &&
test -f "$PAK_OLD_BACKEND/app/main.py" &&
test -f backend/app/main.py &&
test ! -e "backend-failed-$PAK_UPDATE_STAMP" &&
mv -T backend "backend-failed-$PAK_UPDATE_STAMP" &&
mv -T "$PAK_OLD_BACKEND" backend
```

If the UI was published, restore the preserved UI from the first terminal as well. This command assumes the regular UI directory layout from this guide.

```bash
cd "$HOME/Desktop" &&
test -n "$PAK_UPDATE_STAMP" &&
test -n "$PAK_OLD_UI" &&
test "$(dirname "$PAK_OLD_UI")" = "$HOME/Desktop" &&
[[ "$(basename "$PAK_OLD_UI")" =~ ^UI-before-[0-9]{8}-[0-9]{6}$ ]] &&
test -f "$PAK_OLD_UI/index.html" &&
test ! -e "UI-failed-$PAK_UPDATE_STAMP" &&
mv -T UI "UI-failed-$PAK_UPDATE_STAMP" &&
mv -T "$PAK_OLD_UI" UI
```

Remove temporary worker overrides in the shell that will restart the old service. Keep the same database, virtual environment and private files. Restart the old worker with the original settings only when any mismatch has been investigated. Confirm the previous revision on health. For R5 there is no readiness route. You can compare the same reference using the staged R6 tool while the earlier backend is paused and no writes have occurred. Retain the failed source and all backup material for investigation.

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
PAK_OLD_UI="$HOME/Desktop/UI-before-$(date +%Y%m%d-%H%M%S)"
test -f "$HOME/Desktop/UI/index.html" &&
test ! -e "$PAK_OLD_UI" &&
cp -a "$HOME/Desktop/UI" "$PAK_OLD_UI" &&
printf 'Preserved UI at %s\n' "$PAK_OLD_UI" &&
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
