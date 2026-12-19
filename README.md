# PAK Maintenance

PAK **2.0.0-rc.13, delivery revision 6** protects historical reports during corrections, exposes blocked PM responsibility and improves OEE editing. Use the matching backend and prebuilt frontend together.

**Already running rc13 with company data?** Start with [the data-preserving update](deploy/README.md#existing-rc13-installation). With a verified PostgreSQL core 13, this release requires **no migration, new database, PM reimport, password reset or new runtime dependency**. Keep the existing private configuration and PM originals. OEE remains optional. Check the installed module before considering activation.

The [release notes](CHANGELOG.md) list changes since revision 5. The [operator guide](docs/features.md#schedule-a-pm-form) explains schedules and supervisor changes.

## R6-PM.1 schedule review

A pending PM schedule may refer to a superseded plan. Refreshing alone cannot change its stored base version. Deploy both the R6-PM.1 backend and its rebuilt frontend together. The underlying application still reports revision 6. Keep your existing private configuration and PostgreSQL database. No migration, reimport or new dependency is required on a matching R6 system.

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
