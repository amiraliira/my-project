# Development and delivery

[Start](../../README.md) · [Feature reference](../features.md) · [Backend runbook](../../backend/README.md)

## Architecture boundaries

```text
React client -> same-origin /api -> FastAPI adapter -> authenticated routes
             -> domain services -> transactional persistence -> PostgreSQL
```

| Boundary | Source | Responsibility |
| --- | --- | --- |
| Manual ASGI startup | `backend/app/` | Stable `app.main:app` entry point and compatibility imports |
| Configuration | `backend/src/pak_maintenance/settings.py`, `configuration.py` | Literal file parsing, explicit selection/overrides and validated application settings |
| HTTP adapter | `application.py`, `http_security.py` | Lifecycle, request policy, bounded IO and HTTP adaptation |
| API and authorization | `api.py`, `permissions.py`, `security.py` | Routes, authenticated scope, sessions and server-side permission checks |
| Work and scoring | `work_service.py`, `work_review_correction.py`, `score_facts.py`, `performance_service.py` | Participant-specific facts, corrections, approval and completed scores |
| PM | `pm_service.py`, `pm_*.py` | Versioned forms/plans, scheduling, originals, PDFs and immutable evidence |
| Parts and exports | `parts_import.py`, `parts_xlsx.py`, `consumption_service.py`, `reporting_service.py`, `exports.py` | Reviewed imports, exact quantities, scoped/pageable reports and bounded exports |
| OEE | `oee_metrics.py`, `oee_service.py` | Shared metric calculations and daily sheets |
| Storage | `database.py`, `backup.py`, `postgres_backup.py` | Bound SQL, transaction boundaries, schema validation and native backups |

Python files named in the table are under `backend/src/pak_maintenance/` unless another path is shown. Keep calculations and authorization in their domain boundary; a hidden button is not an access-control check. Prefer existing quantity, calendar and scoring helpers over copied formulas.

The retained `backend/launchers/*.cmd` files and `backend/tools/package_portable.py` belong to historical Windows portable tooling and developer regression coverage. They are not the update or startup procedure for this Linux installation. Operators use the [deployment guide](../../deploy/README.md) and manual Uvicorn [backend runbook](../../backend/README.md).

## Compatibility and data contract

The current contracts are backend `2.0.0rc13`, frontend `2.0.0-rc.13`, API 8, core schema 13 and optional OEE 1. Core 12 adds the `CM` and `GENERAL` work categories. Core 13 adds managed locations, equipment status and a saved report location through an explicit PostgreSQL owner migration. The `/api/reports/activities` and `/api/reports/activities/orders` endpoints share date, category, grouping and access scope with the activity chart.

A schema change needs an explicit migration design, stopped-writer and backup/restore plan, native PostgreSQL tests, preservation checks and rollback/reconciliation instructions. Startup must never become an implicit migration or reset hook. A successful version marker check alone does not establish a valid complete storage contract.

## Iteration process

Work in small, reviewable increments. Record each item with:

1. The operator/user scenario and observable failure or desired outcome.
2. A bounded scope and explicit acceptance examples.
3. Data, permission, API and deployment impact.
4. The responsible code boundary and meaningful verification.
5. Remaining risks and a rollback path.

Implement and review one cohesive behavior before adding unrelated requests. Demonstrate the result against the acceptance examples, collect operator feedback, then prioritize the next item. A framework label or a large rewrite is not evidence of quality.

## Definition of done

- The acceptance scenario works and existing data/authorization behavior is preserved.
- Changed behavior has focused tests, including invalid input and relevant role boundaries.
- New schemas, migrations and database-backed features use native PostgreSQL. Run their integration tests against a disposable PostgreSQL database.
- UI changes pass applicable Node tests, TypeScript and production build, with visual interaction checks when layout or navigation changes.
- Documentation has one operational entry point per area, valid links and commands matching the delivered paths.
- The complete deliverable passes its source manifest and starts through the documented entry point.
- Release evidence states what ran, what was reused because bytes were unchanged, skipped checks and environment limits.
- Private settings, live data and original documents are outside source control; operator acceptance of the actual deployment is recorded separately from local QA.

## Test workflow

Use a dedicated local development environment with the runtime dependency pins installed. Some HTTP/PDF tests need additional development dependencies; do not add them to runtime requirements merely to satisfy a test host. Keep generated credentials, QA configuration, TLS keys, runtime data and reports outside source control. No test may point at the company database or company services.

### 1. Verify the source and prepare isolated prerequisites

Record the full Git SHA and inspect local changes before the run. From the project root, verify the delivered source before editing it:

```sh
git rev-parse --verify HEAD
git status --short
python -B tools/verify_source.py
```

The source verifier must exit zero with `successful: true` and `handoffRevision: 2`. During development, expected edited-file checksums must be reconciled by the release packaging process before final verification; do not bypass a mismatch or claim an unchanged delivery.

Install the runtime pins and additional test dependencies in the dedicated environment, from the project root:

```sh
python -m pip install -r backend/requirements.txt
python -m pip install --no-deps -e ./backend
python -m pip install httpx pypdf cryptography
python -m pip check
```

The historical snapshot import, backup and adapter tests require SQLite with its WAL-reset corruption fix: **3.51.3 or newer**, **3.50.7 or newer in the 3.50 branch**, or **3.44.6 or newer in the 3.44 branch**. Check `sqlite3.sqlite_version` in the chosen interpreter. Use a reviewed patched Python/SQLite runtime for those offline tests. PostgreSQL runs the application and the schema 11 and 12 integration tests.

Use a normal development interpreter/virtual environment for the complete suite. Its subprocess tests need ordinary current-directory imports and the installed editable backend package. Windows embedded Python with an isolated `._pth` profile does not provide that environment by default. Windows local-portable tests also require the same real user profile for DPAPI credential protection and PostgreSQL child processes; a restricted execution identity failing those checks is an environment failure, not a reason to disable encryption.

For native PostgreSQL, HTTP/framework, OEE persistence and backup/restore tests, prepare an explicitly disposable **local PostgreSQL 17+** QA cluster with generated data, separate owner/runtime accounts and the reviewed QA configuration. `PAK_POSTGRES_TEST_CONFIG` selects the protected local JSON configuration. The fixtures require loopback, verified TLS, `pak_qa_*` database names and explicit disposable-test authorization; they can initialize and clear only their synthetic targets. The supporting fixture also checks its prepared cluster provenance and bootstrap identity. Do not substitute the normal private company `backend.env`.

On a Windows QA host with an already reviewed PostgreSQL runtime, the preparation entry point is:

```powershell
python -B backend/tools/prepare_postgresql_qa.py --runtime "C:/path/to/reviewed/postgresql" --port 55488
```

Replace the example runtime path with the existing directory containing `bin/postgres.exe`. The helper creates a **new** private cluster under `backend/.build/`, generates synthetic roles and TLS files, and starts only its loopback instance; it does not download a runtime or reuse another cluster. Retain its provenance and inspect the printed configuration/port before selecting that configuration. Use `--prepare-only` when the local host requires a separately managed foreground start. On other hosts, supply an equivalently isolated reviewed QA environment rather than running the Windows helper.

Real Uvicorn TCP/TLS tests additionally require `PAK_QA_TLS_DIRECTORY`, pointing to generated local QA files `root.pem`, `server.pem` and `server.key`. Keep their trust local to the test process. Configure these paths only after checking that they identify the owned test environment. Missing PostgreSQL, certificates or dependencies are a **blocked prerequisite**, not a reason to connect to another installation or treat a skip as a pass.

After the Windows helper has successfully started the new cluster and prepared its roles, select its printed configuration in the same PowerShell terminal. From the project root, the helper's local pointer provides these paths without copying passwords:

```powershell
$pakQaDirectory = (Get-Content -LiteralPath backend/.build/pg-qa-rc4-current.txt -Raw).Trim()
$env:PAK_POSTGRES_TEST_CONFIG = Join-Path $pakQaDirectory 'qa-config.json'
$env:PAK_QA_TLS_DIRECTORY = Join-Path $pakQaDirectory 'tls'
```

Inspect the selected path and provenance before running tests. Keep this generated directory private. A `--prepare-only` run has not started PostgreSQL or completed the role bootstrap and is not yet a ready test target.

### 2. Run the complete backend suite

From the project root, using the configured development interpreter:

```sh
python -B backend/tools/run_checks.py
```

This discovers all backend test modules and writes the generated report at `backend/.build/reports/verification-results.json`. Check its test counts, failures, errors, skipped reasons and module results. The report belongs under `backend/.build/reports/`, not the operating documentation.

Keep this release check sequential. Simultaneous module processes can contend while creating disposable PostgreSQL databases and produce fixture timeouts on Windows. Preserve such a failed report, confirm the exact fixture error, and rerun the affected module after other test workers finish; do not increase application timeouts, disable durability or suppress failed assertions to obtain a passing result.

An exit code of zero means the tests that ran succeeded; optional tests may still have skipped. Report PostgreSQL, real HTTP framework, TCP/TLS, OEE persistence and native backup/restore coverage separately. A discovered or started test is not evidence of a successful check. If a required prerequisite is unavailable, record the affected suites as **blocked/not run**, including the exact reason, and rerun them after preparing that prerequisite. Never describe the result as “all tests passed” while required suites remain skipped, blocked or failed.

For diagnosis after a full run, a focused configuration check is available from `backend/`:

```sh
python -B -m unittest discover -s tests -p 'test_manual*.py'
```

Keep the original full-run result and identify focused reruns. A focused pass does not replace the complete suite requested for a release.

### 3. Run every frontend test and build the release

From `frontend/`, with dependencies installed using the [frontend guide](../../frontend/README.md):

```sh
npm test
npm run build
```

These commands run the complete Node test suite and the TypeScript/Vite production build. The supplied pnpm workflow is also supported; use one package manager consistently for a working folder. A failed build remains failed even when an older `dist/` directory exists. Retain complete failure output, then rerun the affected checks after a fix.

### 4. Verify the final delivery and state the limits

After the final source edits, frontend build and intentional source-manifest refresh, run from the project root:

```sh
python -B tools/verify_source.py
```

Expect exit code zero, the agreed version/revision and `successful: true`. Review the final Git diff, including removals and generated frontend changes, and exclude private files before committing. Record the final full commit SHA and confirm that exact SHA on GitHub after publication.

Keep a concise result for each gate: **passed**, **failed**, **skipped**, or **blocked/not run**, with counts and reasons. Include the interpreter/dependency versions, source SHA, commands, local QA target identity, report location and any changes made after a previous run. Backend unit tests, frontend tests/build, real PostgreSQL integration, real TCP/TLS, browser workflows and source integrity are distinct checks.

For browser acceptance, exercise the requested report/grading, time/parts review, chart drilldown, PM editing/PDF/routing, rial-price import and optional OEE workflows on synthetic local data. Use the [deployment acceptance table](../../deploy/README.md#7-accept-the-workflows-and-record-what-was-actually-checked) for expected behavior. OEE activation and its planner/head role checks are separate from core startup. Do not claim real PM reassignment or company-server OEE activation from a local run.

Local success does not establish production acceptance. The authorized operator follows the [deployment gates](../../deploy/README.md#update-the-working-installation), backup/restore rehearsal and installation smoke checks separately.

## Recorded local verification: 2026-11-26

This table records the Windows verification of the earlier revision-2 snapshot
at commit `633a8bc`. The PostgreSQL-only follow-up of 2026-11-30 passed 41
selected integration and workflow checks, 12 compatibility checks and a local
startup with PostgreSQL core schema 12. The local startup check covered three
role logins and reading OEE lines.

| Check | Recorded result |
| --- | --- |
| Complete backend discovery | 66 modules, 784 test executions: 777 passed, 7 skipped, zero failures/errors. |
| Real database and transport | PostgreSQL 18.7 with separate synthetic owner/runtime roles and verified loopback TLS; real HTTP/framework, Uvicorn TCP/TLS, native backup/restore and OEE persistence checks passed. |
| Frontend | All 130 Node tests passed with no skips; TypeScript/Vite production build succeeded. All 71 rebuilt output files matched the supplied revision-2 build byte for byte. |
| Source integrity | The release packager and root source verifier passed for rc13 revision 2. Recheck the refreshed manifest for the final published commit. |

The backend run used Python 3.14.10, SQLite 3.54.1, FastAPI 0.143.0,
Starlette 1.7.0, Uvicorn 0.54.0, psycopg 3.3.6 and tzdata 2026.5.
Additional test dependencies were httpx 0.28.1, pypdf 7.1.1 and
cryptography 50.0.2. Frontend verification used Node 24.22.1.

Execution preserved the exact original discovery list, including imported and
inherited cases. Forty-one module reports were retained unchanged; 25 modules
were completed once serially after diagnosed private reporter/launcher faults or
timeouts while creating fresh disposable databases during concurrent execution.
The completed aggregate had one result per original module and no source changes
during recovery. Application timeouts, durability, assertions and privilege guards
were not relaxed to make those environmental retries pass.

The seven skips were: no existing mapped drive; no host permission to create a
test symlink; two checks needing unavailable legacy source; the private original
parts workbook; original PM activity-form geometry; and the private original PM
bundle. Generated fixtures still exercised rial-price imports, PM editing/PDF,
explicit routing changes and the other public regression tests. These skips do
not establish acceptance of the company's actual private files.

The disposable runtimes, databases and raw local reports were subsequently
removed at the user's cleanup request. The recorded counts above do not imply
those deleted report paths are still available. Tests did not contact the company
server, change Nginx or write company data. Actual PM reassignment, company-server
OEE activation, representative Linux deployment and production-sized acceptance
remain operator checks in the deployment guide.

## Prioritized follow-up backlog

These are follow-up items, not features claimed by this revision:

| Priority | Item | Acceptance evidence |
| --- | --- | --- |
| P1 | Rehearse the documented update on a representative Linux installation | Operator can complete it with the guide; existing records/passwords and PM downloads remain valid |
| P1 | Establish production-sized performance budgets | Reproducible query/page/refresh timings and resource use on representative, appropriately protected data |
| P1 | Add repeatable CI release checks | Incomplete upload, import failure, case collision and manifest mismatch fail before a release is published |
| P2 | Reduce large modules incrementally where ownership is unclear | Behavior/authorization tests remain stable; API and storage contract impact is explicit |
| P2 | Expand role-based workflow and accessibility review | Recorded scenarios for technician, supervisor, planner and head, including keyboard/24-hour entry |

Do not combine these into an unreviewable rewrite. Prioritize with the operator after the current acceptance criteria are met.
