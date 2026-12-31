# PAK Maintenance

> **Development candidate** · [Local checks and architecture](qa/README.md) · [Daily line entry and workbook review](backend/oee/README.md#4-start-the-application-and-use-oee) · [Deployment checks](deploy/README.md)

**2.0.0-rc.13 · revision 7 · R7-OEE.1** is the candidate on [develop](https://github.com/amiraliira/my-project/tree/develop). The [main branch](https://github.com/amiraliira/my-project/tree/main) records the previously deployed R6-PM.3 package. Match the release marker, backend and prebuilt frontend before switching. Pushing a commit does not start an installation. This candidate still needs an operator's Linux preflight and approval.

**Already running rc13 with company data?** Start with [the data-preserving update](deploy/README.md#existing-rc13-installation). With a verified PostgreSQL core 13, this release requires **no migration, new database, PM reimport, password reset or new runtime dependency**. Keep the existing private configuration and PM originals. OEE remains optional. Check the installed module before considering activation.

The [release notes](CHANGELOG.md) list changes by revision. The [operator guide](docs/features.md#schedule-a-pm-form) explains schedules and supervisor changes.

## Linux deployment

Use the [preflight and update instructions](deploy/README.md#assisted-linux-update) to check a reviewed commit from this repository. Running `deploy.sh` without arguments checks the candidate. A Git push alone does not deploy the site.

If the line screen reports that OEE is missing, see [Enable OEE during deployment](deploy/README.md#enable-oee-during-deployment). The explicit option installs the absent module after a verified backup and checks the existing records. In this development copy, either the technical head or the maintenance planner can add machines manually or from the downtime workbook.

## Weekly release and archive

The technical head reviews **صدور هفتگی PM** in the management inbox or the PM workspace. Existing active plans stay active. [Review and send selected sheets](docs/features.md#release-weekly-pm-sheets) without entering a new activation date. Choose **بایگانی** beside a form in **برگه‌ها** to [find its completed sheets](docs/features.md#find-completed-sheets) by original planning week. Both actions are available from the application.

## PM schedule review

The [PM calendar](docs/features.md#schedule-a-pm-form) opens with one row per form. New 15-day and 45-day presets use two and six planning weeks. Installing this patch leaves saved schedules, annual exceptions and issued work unchanged. Review legacy day-based plans individually before saving any changes. Keep the optional `PM48-reference.json` private and outside the source and web root.

A pending PM request may refer to a superseded plan. Refreshing alone cannot change its stored base version.

A chief opens **برگه‌ها و تقویم PM → تأیید تغییرات → بررسی و تصمیم**. Compare the current plan with the proposal. Choose the value to retain for each conflicting group. A calendar choice includes the start date, recurrence, annual weeks and year-specific exceptions. Changes in unrelated groups stay in place. Enter a reason and check the confirmation box. If the plan changes again, click **دریافت آخرین وضعیت و بازبینی** and review the new comparison before confirming. The decision note is kept. If changes are already present, confirmation closes the request without publishing a revision. Reject the request to retain every current value. An archived or incompatible sheet requires separate review.

## Choose your task

| Task | One authoritative guide |
| --- | --- |
| Install on a prepared Linux host using a verified PAK backup | [New host](deploy/README.md#install-on-a-new-host-from-a-verified-backup) |
| Configure, check and run FastAPI manually | [Backend](backend/README.md) |
| Back up, inspect or explicitly upgrade the database | [Database](backend/schema/README.md) |
| Enable the optional OEE module | [OEE](backend/oee/README.md) |
| Build or troubleshoot the frontend | [Frontend](frontend/README.md) |
| Preserve PM originals, private settings and backups | [Runtime data](docs/runtime-data/README.md) |
| Understand report categories, activity charts and PM workflows | [Feature reference](docs/features.md) |
| Develop or verify a release locally | [Development](docs/development/README.md) |

## Version contract

| Component | Contract |
| --- | --- |
| Backend application | `2.0.0rc13` |
| Frontend application | `2.0.0-rc.13` |
| API | `8`, including personnel activity drilldown and PM routing review |
| Core schema | **13** |
| Optional OEE module | **1** |
| PostgreSQL | 17 or newer |

These are separate version numbers. A page label does not identify the database schema. Startup verifies storage and runtime privileges; it never creates or migrates the database.

## Source and runtime locations

The delivery folder is `PAK-Project/`. The examples preserve the working Linux installation's existing locations:

```text
~/Desktop/
  PAK-Project/              extracted release to verify and install
    README.md
    backend/               FastAPI entry point, package, schemas and tests
    frontend/              React source and generated dist/
    deploy/                this update procedure and Nginx examples
    docs/                  current product and developer references
    tools/                 release verification helpers
  backend/                 active backend source
  venv/                    existing Python environment
  UI/                      existing Nginx document root
  PAK-data/                private runtime data, outside the release
    backend.env
    seed/
    backups/
    logs/
```

If the installation is elsewhere, substitute the actual paths consistently. Keep the existing PostgreSQL database, password hashes, private `backend.env` and PM seed; source updates do not replace them. The release contains no real credentials, live database or replacement seed dataset.

## Verify a complete delivery

From the extracted release root, before editing it:

```sh
cd "$HOME/Desktop/PAK-Project"
python3 -B tools/verify_source.py
```

Expect JSON with `successful: true` and `handoffRevision: 6`. If verification reports a missing file or checksum mismatch, extract a fresh copy of the full archive.

Obtain the complete project from GitHub at the agreed commit or use its matching release ZIP. Preserve exact filenames, including `__init__.py`, `.gitignore`, `.gitattributes` and `.env.example`.
