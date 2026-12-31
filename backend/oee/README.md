# OEE

[Project README](../../README.md) · [Backend](../README.md) · [Database upgrade and backup](../schema/README.md) · [Nginx deployment](../../deploy/README.md)

PAK **2.0.0-rc.13, delivery revision 7** requires **core schema 13**. The optional **OEE module uses version 1**.
Verify the core schema and backend startup before activating OEE.

For the supported Docker deployment, follow [Enable OEE during deployment](../../deploy/README.md#enable-oee-during-deployment) to run the backup, installation and verification together. The steps below are the manual alternative. Skip the creation SQL after successful activation.

**Already using OEE successfully? No OEE SQL is required for this revision.**
Keep the existing version-1 module, line definitions and daily sheets. The
installation transaction below applies only when all four OEE tables are absent.

An rc12 installation with OEE v1 keeps its existing lines, daily sheets and immutable revisions through the [required core upgrade](../schema/README.md#3-apply-only-the-required-migrations). Preserve its current database, selected private `backend.env`, PM originals and verified backups. Do not reinstall OEE, reset accounts or reimport PM as part of that upgrade. Core health and a visible OEE menu do not establish that the module is active in the connected database.

This is a manual procedure for the Linux Docker host. It uses `FanipakDB`,
`pak_maintenance`, owner `admin`, runtime `pak`, and this release at
`$HOME/Desktop/PAK-Project/backend` for the newly extracted release's maintenance
source. It loads the existing private configuration; it does not replace the
active backend merely by running a diagnostic. After deployment, the same tools
are available in `$HOME/Desktop/backend`. Run commands yourself; no server
automation is required.

## Diagnose before activating anything

Use the **same private configuration as the running backend**, preserving its actual path and contents. Set `PAK_ENV_FILE` explicitly; a file named `backend.env` is not discovered automatically. Do not source it as shell code. First run the local preflight, which opens no database:

```sh
cd "$HOME/Desktop/PAK-Project/backend"
export PAK_ENV_FILE="$HOME/Desktop/PAK-data/backend.env"
python -B tools/check_installation.py --config
```

After that local check succeeds, run the read-only database diagnostic. It does not install OEE, change privileges, import PM or modify records:

```sh
python -B tools/check_database.py --json
```

The JSON identifies the selected configuration path and exported setting names,
the actual connected database/login, core/runtime validation, OEE table/column
presence, module marker, enabled evidence guards and exact runtime rights. It
does not contain the database password or raw driver exception text. A browser
page version or successful core startup cannot establish that optional OEE is
installed in that same database.

The report lists overall `status` and `oee.status` separately. An earlier core
schema can need an upgrade while the installed OEE module is already `ready` at
version 1.

| `status` | Interpretation and next step | Exit code |
| --- | --- | --- |
| `ready` | Core/runtime checks and OEE metadata checks passed; skip installation. If `activeLineCount` is zero, the technical head or planner must define or activate a line before daily entry. | 0 |
| `core-upgrade-required` | An earlier supported core is connected. Apply the documented core upgrades for the inspected marker and retain any existing OEE v1 installation. | 1 |
| `core-invalid` | Core marker or full core contract failed. Use the database guide; do not manufacture a marker or initialize a replacement. | 1 |
| `runtime-privileged` | The selected login has administrative, schema-creation or ownership authority. Correct the selected login/overrides or identified privilege problem first. | 1 |
| `oee-missing` | All four optional tables are absent in the connected database. Follow the guarded owner-run installation below after a verified backup. | 2 |
| `oee-partial` | Some objects, columns, marker or enabled evidence guards are incompatible. Preserve their data and investigate; do not recreate the module. | 3 |
| `oee-permissions` | The objects exist but the limited runtime grants do not match. The schema owner must inspect the exact rights; do not grant ownership or `ALL`. | 4 |

An unreadable configuration or connection also exits 1 with a redacted error.
Complete core validation and metadata inspection use read-only transactions;
repeat the diagnosis after concurrent maintenance or a configuration change.
The human-readable form is `python -B tools/check_database.py`. Send diagnostic
output for private review rather than sending the private `backend.env` file. **STOP** on a wrong database/login, core error, partial module or unexpected permissions; use the next step for that reported status rather than running activation blindly.

## 1. Confirm prerequisites

1. For an actual module installation, stop all PAK writers during the maintenance window; see the [database backup procedure](../schema/README.md#2-back-up-the-current-database).
2. Complete its [native backup and restore drill](../schema/README.md#2-back-up-the-current-database).
3. [Upgrade and verify core schema **13**](../schema/README.md#3-apply-only-the-required-migrations). Keep the backup path in the same terminal.
4. Confirm `pak` is the existing limited runtime role and `admin` owns the schema. Substitute the inspected actual container/database/role names consistently if they differ from the examples.

```sh
cd "$HOME/Desktop/PAK-Project/backend"
docker exec -i FanipakDB psql -X -v ON_ERROR_STOP=1 -U admin -d pak_maintenance < schema/inspect.sql
```

Interpret the optional table list:

| Existing state | Action |
| --- | --- |
| None of the four OEE tables exists | Continue to step 2. |
| All four exist and `oee_module` has exactly one version-1 row | OEE is already installed; skip step 2. Verify grants in step 3. |
| Some tables only, another marker, or an error | Stop. Keep the data and inspect the error; do not drop/recreate the module. |

There is no `.env` switch to install OEE. `PAK_SCHEDULING_ENABLED` controls PM
issuance, not OEE, and can stay false. Enabling OEE does not import PDF files,
reset passwords, create daily sheets or start PM scheduling.

## 2. Install only when all four OEE tables are absent

Copy the reviewed SQL into the container so `psql` can include it in the same
guarded transaction. This copies a SQL file; it does not execute it yet.

```sh
docker cp schema/postgresql-oee-v1.sql FanipakDB:/tmp/pak-oee-v1-rc13.sql
```

Run the following whole block. It explicitly checks core 13, a separate limited
runtime role, and absence of all OEE tables before creating anything. All DDL,
marker insertion and grants commit together; any SQL error stops and rolls back.

```sh
docker exec -i FanipakDB psql -X -v ON_ERROR_STOP=1 -U admin -d pak_maintenance <<'SQL'
BEGIN;
SET LOCAL search_path TO public,pg_catalog;
SELECT pg_advisory_xact_lock(158137761,1);
DO $guard$
BEGIN
 IF (SELECT array_agg(version) FROM public.schema_version) IS DISTINCT FROM ARRAY[13] THEN
  RAISE EXCEPTION 'Core schema 13 is required before enabling OEE in this release';
 END IF;
 IF current_user='pak' OR NOT EXISTS (
  SELECT 1 FROM pg_roles WHERE rolname='pak'
   AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)
 ) OR has_schema_privilege('pak','public','CREATE') THEN
  RAISE EXCEPTION 'Use a separate schema owner and an existing limited pak runtime role';
 END IF;
 IF EXISTS (
  SELECT 1 FROM information_schema.tables WHERE table_schema='public'
   AND table_name IN ('oee_module','oee_lines','oee_sheets','oee_sheet_revisions')
 ) THEN
  RAISE EXCEPTION 'OEE tables already exist; inspect them instead of recreating them';
 END IF;
END;
$guard$;
\i /tmp/pak-oee-v1-rc13.sql
GRANT SELECT ON public.oee_module TO pak;
GRANT SELECT,INSERT,UPDATE ON public.oee_lines,public.oee_sheets TO pak;
GRANT SELECT,INSERT ON public.oee_sheet_revisions TO pak;
COMMIT;
SQL
```

Expected: exit code zero and `COMMIT`, with no errors. Existing core rows and passwords remain
unchanged. Do not run the raw creation file twice or run it outside this explicit
transaction. Its historical module version remains 1 across supported core
upgrades; this delivery's activation prerequisites are core 13. **STOP** on any error, retain it and inspect the actual module state before retrying. Do not delete existing OEE objects to satisfy an absence check.

## 3. Verify the module and runtime access

```sh
docker exec -i FanipakDB psql -X -v ON_ERROR_STOP=1 -U admin -d pak_maintenance <<'SQL'
BEGIN READ ONLY;
SELECT current_database() AS database_name,current_user AS inspection_user;
SELECT version AS core_schema_version FROM public.schema_version;
SELECT version AS oee_module_version FROM public.oee_module;
SELECT tgname,tgenabled FROM pg_trigger
 WHERE NOT tgisinternal
  AND tgrelid IN ('public.oee_sheets'::regclass,'public.oee_sheet_revisions'::regclass)
  AND tgname IN ('oee_revisions_immutable','oee_sheets_no_delete') ORDER BY tgname;
SELECT table_name,
 has_table_privilege('pak','public.'||table_name,'SELECT') AS can_select,
 has_table_privilege('pak','public.'||table_name,'INSERT') AS can_insert,
 has_table_privilege('pak','public.'||table_name,'UPDATE') AS can_update,
 has_table_privilege('pak','public.'||table_name,'DELETE') AS can_delete,
 has_table_privilege('pak','public.'||table_name,'TRUNCATE') AS can_truncate,
 has_table_privilege('pak','public.'||table_name,'TRIGGER') AS can_trigger
FROM information_schema.tables WHERE table_schema='public'
 AND table_name IN ('oee_module','oee_lines','oee_sheets','oee_sheet_revisions')
ORDER BY table_name;
SELECT 'oee_lines' AS table_name,count(*) AS row_count FROM public.oee_lines
UNION ALL SELECT 'oee_sheets',count(*) FROM public.oee_sheets
UNION ALL SELECT 'oee_sheet_revisions',count(*) FROM public.oee_sheet_revisions
ORDER BY table_name;
COMMIT;
SQL
```

Expected core **13**, OEE **1**, two enabled (`O` or `A`) guards, and:

| Table | SELECT | INSERT | UPDATE | DELETE / TRUNCATE / TRIGGER |
| --- | --- | --- | --- | --- |
| `oee_module` | true | false | false | false |
| `oee_lines` | true | true | true | false |
| `oee_sheets` | true | true | true | false |
| `oee_sheet_revisions` | true | true | false | false |

The runtime role is the limited PostgreSQL login `pak`, not the website admin
account. Diagnose conflicting configuration or inherited database authority using
the [runtime-role section](../schema/README.md#runtime-database-role). Do not
shell-source the selected private configuration or use its runtime password for owner maintenance. For an existing rc12 OEE module, record these counts before and after the core update while writers are stopped; existing lines, sheets and revisions must be preserved.

For an existing complete module with **missing** grants, its schema owner can
run only the three `GRANT` lines from step 2, then repeat this verification.
Unexpected extra authority can come from role membership or PUBLIC grants;
investigate those sources rather than issuing `GRANT ALL` or deleting history.
Do not turn `pak` into the table owner. The two immutable evidence guards must
remain enabled.

From the same selected runtime configuration, repeat `python -B tools/check_database.py --json`. Expect exit code **0**, `status: ready`, `coreVerified: true`, core marker `[13]`, OEE marker `[1]`, both enabled guards and matching limited runtime rights. A new module normally has zero lines/sheets; an existing module retains its recorded counts. **STOP** if these checks fail; owner SQL success alone does not prove runtime access.

## 4. Start the application and use OEE

Use the [matching backend](../README.md) and frontend. In this development build, **رئیس فنی** (head) and **کارشناس نت** (planner) can configure machines, enter shifts, correct records and read reports. The website administrator role alone does not grant OEE access. Existing core 13 and OEE 1 installations need no schema change for these features. Keep the server configuration and the four OEE tables intact.

### Empty screen or missing module

- When the module is ready but there are no machines, use either startup route below. Running installation SQL again will not populate the list.
- When the module is missing or permissions are incomplete, follow sections 1–3 of this guide. An unavailable module and an empty catalog require different actions. The API refuses writes if required guards or grants are missing.

### Start with the downtime workbook

1. Open **کارکرد خطوط و OEE → ورود از اکسل**. Drop one monthly XLSX file such as `1405.08.xlsx`. Use the Persian year and month of the records in the filename. Save recalculated formulas in Excel before reading. The browser uses the cached values and never runs macros or formulas.
2. Use numbered daily tabs and the **کل** summary. The parser expects the existing two header rows at 3–4 and data from row 5. Daily columns A–G are machine, code, start, end, downtime minutes, cause and failure count. On **کل**, A/B identify the machine, C/E hold downtime minutes and count, and G holds monthly operating minutes. Put matching start, end and reason entries on separate lines in each cell for multiple stops.
3. Check totals and expand **مشاهده مغایرت‌ها و ردیف‌های ناقص**. The list distinguishes invalid dates, missing clocks, time overlaps, count or duration disagreements and ambiguous codes. A missing time is never inferred. Monthly operating time is a comparison value and cannot supply individual shift times.
4. Select up to 100 unambiguous codes. Review and confirm **تطبیق و افزودن**. Only selected codes and names go to the API. It matches existing machine codes without replacing their definitions or reactivating inactive lines. The transaction creates only new machines. Cancel to leave the database unchanged. The workbook stays in the browser and is discarded when you leave the workspace or reload.
5. In **توقفات روزانه**, choose **باز کردن روز**. Verify the device and date, set the shift hours, then use **انتقال به فرم این شیفت**. Only complete intervals within the shift are proposed. Check overnight events against the date on which the shift started. Check the cause and classification before saving. If the button says **بررسی مغایرت**, inspect the source values and enter the corrected time manually. Selecting or matching a file never finalizes a shift.

### Start manually or set recurring hours

1. Select **تعریف خط جدید** and enter a unique code and name. Hall, equipment and component links are optional. For an existing line, select it and open **تنظیمات دستگاه**.
2. Enter the normal morning start. Select **دو شیفت ۱۲ ساعته از شروع صبح** to propose two consecutive shifts. Adjust all four times independently. For example, 06:30–18:30 and 18:30–06:30 end the following morning. Leave both fields of a shift empty to omit its preset. Overlapping presets are rejected.
3. Add product profiles with standard units per minute only when speed performance is required. Save the device. Presets apply to new forms and remain editable per shift. Previously saved forms retain their recorded times and product rates.

### Complete and review a shift

1. Choose the date on which the shift **starts** and select **شیفت صبح** or **شیفت شب**. Enter the actual start and end in 24-hour format. An earlier end means the next day. Overlapping shifts on the same device are rejected even across midnight.
2. Enter the production count if known. A blank count is unknown, while zero means measured zero. Use the single count and product label or select one or more configured products with **+ محصول**. Expand the optional fields for operator, supervisor, tank number and notes. New technical sheets omit waste. Historical sheets with recorded quality keep their original fields.
3. Add each stop with **+ توقف**. Select its class, start, restart and cause. A single incident can name several components. Avoid entering its duration twice. Use the extra fields to record root cause and corrective action.
4. Save a draft until the shift ends, then use **ثبت نهایی شیفت**. A correction to a final sheet requires a reason and appends a revision. Refresh and compare if another user has saved a newer version.
5. Open **گزارش و سوابق**, choose the period and optionally a line. Final shifts contribute to the totals. The list also identifies drafts. Select a shift row to reopen it. **خروجی CSV برای اکسل** exports the machine summary for the selected period. The columns use minutes, production units and percentages. When importing the CSV into Excel, set the machine code column to Text to preserve leading zeros.

### Reading the numbers

Only technical stoppage reduces operating time. For a 720-minute shift with 30 technical minutes and 60 minutes of CIP, operating time is 690 minutes and availability is 95.83%. Planned cleaning and nontechnical intervals remain in operating time. The report divides total operating minutes by the failure count for MTBF, and technical minutes by the same count for MTTR. With no failures these ratios are undefined. Period ratios use summed facts.

Missing production, standard speed or quality can leave dependent values blank. Technical availability is still meaningful without a rejection count. **A dash for quality or full OEE does not mean zero or 100%.** Confirm the details and sample arithmetic before using a new release on production data.

## 5. Troubleshooting

- **Cannot import `__version__`:** source package problem; use the backend README.
- **Core schema mismatch:** use the database migration procedure first; do not
  edit a marker to force startup.
- **OEE not installed:** confirm this is the same database configured in the
  selected private `backend.env` (or the identified legacy `.env` fallback). Check all four tables and restart the backend after
  successful activation.
- **Permission denied / failed limited-role check:** use `admin` for maintenance
  and `pak` for normal FastAPI execution, with the scoped grants above.
- **Tables exist but schema/guards are incomplete:** keep the verified backup
  and error output. This is not an absent module; do not recreate it in place.
- **UI says rc10 or cannot reach API:** resolve matching frontend/backend and
  Nginx `/api` routing in the [deployment README](../../deploy/README.md); SQL will
  not replace a cached UI.

Use this single procedure for the reported Linux/Docker installation. Historical portable local-test launchers and their payload paths are not prerequisites for this update.
