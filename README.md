# PAK Maintenance

PAK **2.0.0-rc.13, delivery revision 5** adds PM design with custom intervals, exact 15-day and 45-day schedules, single-year week changes, supervisor delivery checks and text inspection results. It includes the revision 3 location, equipment and reporting changes.

**Updating from revision 3 on core schema 13?** Use the [revision 5 deployment steps](deploy/README.md#updating-from-rc13-revision-3). There are no new dependency pins or schema migrations. Install the matching backend and UI. Existing PM plans keep their current rules until an authorized user changes them. See [PM schedules and weeks](docs/features.md#schedule-a-pm-form).

For an existing installation, start with the [deployment guide](deploy/README.md#update-the-working-installation). It covers source verification, backup, schema check, backend switch and frontend publication in order.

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

Expect JSON with `successful: true` and `handoffRevision: 5`. If verification reports a missing file or checksum mismatch, extract a fresh copy of the full archive.

Obtain the complete project from GitHub at the agreed commit or use its matching release ZIP. Preserve exact filenames, including `__init__.py`, `.gitignore`, `.gitattributes` and `.env.example`.
