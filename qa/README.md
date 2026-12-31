# PAK local development and quality checks

[Project](../README.md) · [Run locally](#run-locally) · [Skills](#project-skills) · [Findings](#architecture-review) · [Roadmap](#next-changes)

**Scope** — R7-OEE.1 development candidate based on R6-PM.3, API 8, core schema 13, optional OEE schema 1. This is a development candidate. No production operation, schema migration, PM reimport, SSH, GitHub push or background deployment is part of these checks.

## Run locally

On the prepared Windows PC, open the **PAK-Dev** folder. Double-click [Test-PAK.cmd](../Test-PAK.cmd) and choose a number. The same choices work in the VS Code terminal from the project root.

| Menu | PowerShell | Scope |
| --- | --- | --- |
| 1 | `.\Test-PAK.cmd fast` | Python error checks, architecture, skills, test harness, selected backend unit tests and the frontend unit suite |
| 2 | `.\Test-PAK.cmd ui` | TypeScript, a temporary Vite production build plus offline XLSX checks and Chromium journeys |
| 3 | `.\Test-PAK.cmd check` | Both previous profiles plus selected PostgreSQL-backed checks, including a synthetic native restore |
| 4 | `.\Test-PAK.cmd watch` | Run fast once, then repeat when a watched source changes. Stop with Ctrl+C |
| 5 | `.\Test-PAK.cmd extended` | Fast, UI and the extended PostgreSQL and HTTP suites in [run.py](run.py) |

**VS Code.** Use Terminal → Run Task → PAK: watch. The Windows task also requests permission to run on folder open. If prompted, review the local task definitions in `.vscode/tasks.json` before allowing automatic tasks for this folder. VS Code remembers that decision. Running the task manually works without enabling startup automation. Stop it with Tasks: Terminate Task. Avoid starting a second watcher in the menu.

The watcher checks the named source folders in [run.py](run.py) every three seconds, waits for edits to settle and runs one batch at a time. Saving during a run schedules another pass. It never builds the UI, starts PostgreSQL or pushes commits. After changing backend behavior, run check or extended explicitly. After changing the UI, run ui to test the fresh build.

Look for **PASS: PAK** at the end of a one-shot profile. A failed stage exits with a nonzero code. The watcher stays open after failures. Find the first failing stage, fix the cause and repeat it. A count of successful test methods alone does not establish a successful backup, clean shutdown or deployable release.

### On a different computer

Use a clean checkout of the develop branch. The public package omits private editor settings and assistant skills. The skill metadata check applies when the local .agents folder exists. All other checks also run from the public checkout. Use Python 3.12 or 3.13, Node 24, pnpm and PostgreSQL 18 tools. These commands illustrate a new Linux development environment, not a production installation. Run as an ordinary user.

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r qa/requirements.txt
(cd frontend && pnpm install --frozen-lockfile)
(cd qa/browser && npm ci && npx playwright install chromium)
export PAK_QA_RUNTIME=/usr/lib/postgresql/18
python -B qa/run.py fast
python -B qa/run.py ui
python -B qa/run.py check --runtime "$PAK_QA_RUNTIME"
```

[QA packages](requirements.txt) are separate from server requirements. Point PAK_QA_RUNTIME to the installation root containing bin/postgres, initdb, pg_ctl, pg_dump and pg_restore, never a data directory. On Windows the launcher recognizes the existing sibling work caches, the project virtual environment, the default Chrome executable and PostgreSQL 18 in Program Files. Keep the existing work/pm-qa-deps, work/pak-local-qa/deps and work/pm-pg-runtime folders on this PC. Use PAK_CHROMIUM_PATH for a locally installed Chromium executable when needed. A fresh Linux setup has not been validated in this Windows session.

### What the checks prove

The Windows checks are separate layers. The **fast** profile exercises the harness, calculation rules, frontend logic and architectural boundaries. The **ui** profile compiles TypeScript, builds in a temporary directory, checks the workbook reader with synthetic ZIP/XML input and drives the built application in Chromium. The database selection in **extended** runs isolated integration tests, including recovery and authorization checks. Consult each test run for exact counts, failures and skips.

- The browser suite intercepts all requests and rejects unexpected traffic. It covers RTL and mobile layout, incompatible startup, manual issue, cancellation, stale versions, role restrictions, order refresh, manual machine creation, overnight presets, workbook selection and cancellation, conflicting rows, draft/final payloads, CSV download and reopening a shift. Input files in the automated suite are generated in memory. Browser responses are synthetic. A real browser-to-FastAPI round trip remains a separate acceptance check.
- [pg.py](pg.py) sets up a new private PostgreSQL 18 cluster on a random loopback port with TLS, synthetic accounts, separate roles and a clean source staging directory. It excludes inherited database settings, verifies the postmaster identity and cleans up its own directory. No installed service, company dump, private seed, user credentials or .env file is required. Focused database selections fail on a skipped or empty suite. Do not pass an existing connection string.
- To isolate connection problems run `python -B qa/pg.py --runtime <PG18-root> --smoke` with the actual installation path. It checks TLS, rejection of an untrusted CA and SQL scoring parity. For a single suite replace --smoke with a module, for example test_pm_weekly_issue. For the wider historical backend catalog use --full and inspect environment-specific skips separately.
- [architecture.py](architecture.py) inspects top-level package imports and direct SQLite imports, then flags SQL calls nested in loops for review. Use `python -B qa/architecture.py --json` for locations. It does not prove that dynamic imports are acyclic or that a loop is costly.
- Run `python -B tools/verify_source.py` against the matching manifest. The release profile adds that check before extended. Normal development tests allow intentional edits. Review changed paths before packaging. Never regenerate a checksum solely to make unreviewed changes pass.
- No hosted CI or server-side job is enabled. Verify the release metadata and test Linux before production use.

## Project skills

These optional editor integrations are local to the development PC.

Start a new Codex session with this folder as its workspace. Use the exact name in the first column with a concrete request. [validate_skills.py](validate_skills.py) checks all eight definitions, interface metadata and referenced test modules. It cannot certify every answer a model gives.

| Skill | Typical request |
| --- | --- |
| $pak-architecture | Trace a new production shift from UI to PostgreSQL and identify ownership |
| $pak-database-safety | Plan a synthetic upgrade and compare protected tables |
| $pak-pm-validation | Check nominal periods, exact days, overrides, owners and Saturday release |
| $pak-oee-validation | Reconcile a shift with CIP and technical stops |
| $pak-workflow | Check self-grading restrictions and coworker scores |
| $pak-ui-review | Verify Persian RTL and mobile interactions with synthetic routes |
| $pak-performance | Measure repeated refreshes and SQL calls per workflow |
| $pak-release | Report evidence and blockers before a release |

## Architecture review

### Boundaries

The application is a modular monolith. React uses one API contract. [The FastAPI entry point](../backend/app/main.py) creates [the application](../backend/src/pak_maintenance/application.py). The shared [API dispatcher](../backend/src/pak_maintenance/api.py) invokes domain services that use [bounded SQL and transactions](../backend/src/pak_maintenance/database.py). PostgreSQL owns issued records, current roles and historical evidence. Keep these atomic workflow boundaries together while adding production features.

For example, [weekly review](../frontend/src/PmWeeklyIssue.tsx) selects a visit before [weekly issue](../backend/src/pak_maintenance/pm_weekly_issue.py) rechecks authorization, date, snapshot and supervisor, creates the order and occurrence, and updates the plan cursor. Review must never issue an order. The authoritative uniqueness key is the plan and Persian year/month/week. The supervisor inbox and counts must derive from the same committed occurrence.

The local scan examined 60 top-level Python modules and 45 TSX files. It found no unconditional top-level package import cycle and flagged 60 SQL call sites in loops for review. Administrative and offline code is included. These are candidates for measurement, not a count of runtime faults. Re-run the scanner after structural changes.

### Local fixes and evidence

1. **Explicit Persian intervals.** [The parser](../backend/src/pak_maintenance/pm_schedule.py) used to replace the adjective in «دو هفتگی» with a one-week default, losing the count. The parser now preserves Persian numbers, digits and half-spaces. Tests cover six-week labels, conflicts and meter conditions. This does not reschedule saved plans. Compare existing stored recurrences against the source before proposing any corrections.
2. **Long gaps in PM visits.** The old edit guard returned 409 after scanning 24 months even with no missed occurrence. [The shared calculation](../backend/src/pak_maintenance/pm_service.py) now checks up to the requested month, reads issued keys once per plan, and distinguishes future visits from actual debt. [The real database cases](../backend/tests/test_pm_cadence_pg.py) issue a 36-month plan manually, edit after a long gap, reject an edit when a real visit is overdue and allow it after issuance. [The calculation cases](../backend/tests/test_pm_cadence.py) cover overrides. The fix does not modify a schema, existing record or password.
3. **Supervisor eligibility.** [The head-only queue](../backend/src/pak_maintenance/pm_responsibility.py) identifies a submitted single-technician PM with no eligible supervisor. A substitute approval is tied to one submission and both account versions. [Integration tests](../backend/tests/test_pm_responsibility.py) check account revocation, restored ownership, duplicate decisions, audit rollback and preservation of the execution evidence. A substitute cannot correct the technician’s work.
4. **Weekly revision.** [Selection, preview, issue and history](../backend/tests/test_pm_weekly_issue.py) use the revision that applies to the selected visit. The schedule owner remains the current routing authority.
5. **Manual issue cost.** The same PostgreSQL test counted 288 statements for 40 visits and 3,508 for 500 before batching. It now counts 15 for either size, including the transaction. The test checks rollback and per-visit evidence. These are statement counts on synthetic records. Small-batch elapsed time varied and no production latency target is inferred.
6. **OEE integrity and daily entry.** [Write checks](../backend/src/pak_maintenance/oee_service.py) require the module, evidence guards and runtime grants. A missing guard fails the write without disabling ordinary PM. [Service tests](../backend/tests/test_oee_service.py) cover both authorized roles, preset overlap, existing machine codes, technical-only shifts, quality history, revisions, adjacent days and rejected writes. [The operator guide](../backend/oee/README.md#4-start-the-application-and-use-oee) explains the workbook and what an unknown value means.
7. **UI request lifecycle.** [Browser scenarios](browser/browser.test.cjs) cancel delayed technician openings, keep form input during a keyboard tab switch, count reads after saving and verify report totals after approval. Partial submission failures retain a saved draft for retry.
8. **Reporting load.** [FastAPI](../backend/src/pak_maintenance/application.py) offloads regular JSON serialization to a worker. [The OEE period view](../backend/src/pak_maintenance/oee_service.py) fetches a projection and aggregates final facts by machine. The full shift remains available on selection. Compare response bytes and concurrent health latency with realistic data before making a performance claim.

### Next changes

1. Add a browser → local FastAPI → disposable PostgreSQL journey for a Saturday issue and its inbox read. Include an OEE sheet round trip and a second user checking the saved report. Retain the isolated browser suite for predictable conflict tests.
2. Extract report queries, grading policy and transition checks from work_service.py incrementally. Keep one transaction per command. Use portable application interfaces, explicit authorization and idempotent request keys. Keep the core response shape stable while React migrates.
3. [Application configuration](../backend/src/pak_maintenance/configuration.py) requires PostgreSQL. Six package files and two maintenance tools still import sqlite3. The architecture gate prevents new direct imports outside these legacy locations in app, src, tools and qa. Isolate remaining historical import adapters behind a dedicated tool, separate the exception mapping, then remove each legacy allowance after parity tests. Do not run conversions against existing company data.
4. For production integration keep asset and staff identifiers authoritative in master data. Store versioned product rates and immutable shift facts in the production domain. Link maintenance events by stable IDs and an explicit time interval. Reconcile unmatched records, retain corrections and enforce unique source-event IDs. OEE is a calculated view of those facts. A queue or separate service needs measured demand and a retry/replay design first.
5. Before any release, rehearse a new installation and an upgrade on an isolated Linux target with synthetic records, independently verify a native restore and compare protected table fingerprints, then agree on a rollback boundary. The deployed launcher and source checkout must be versioned and tested together. No company environment was inspected during this review.
