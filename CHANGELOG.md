# Changelog

## R7-OEE.1 — Machine entry and weekly PM reliability

- Enable both the technical head and planner to configure machines and record shifts. Review XLSX downtime reports in the browser. Create matched machines only after confirmation. Transfer consistent time ranges into the chosen shift for review.
- Save per-machine morning and night presets. Record technical shifts without a waste count. Keep CIP in operating time and preserve unknown quality. Export final machine totals to CSV and open shift details from the report.
- Keep the correct historical PM form title, batch weekly issue and allow an audited substitute to approve an eligible submission without changing its execution evidence.
- Fix delayed technician form opening, duplicate refreshes and stale activity totals after approval. Add isolated local browser and PostgreSQL checks.
- Keep API 8, PostgreSQL core 13, optional OEE 1 and existing runtime dependencies. Add explicit client capability checks to prevent mixing a new UI with the previous backend.
- Pin the assisted Git update to the reviewed head of my-project/develop and verify the running service and effective settings before switching. No automatic deployment on push.


## R6-PM.3 — Head review and weekly archive

- Retain the R6-PM.2 calendar. Compute eligible visits on demand in Tehran time. Only the technical head can select and confirm a batch. A supervisor change in the weekly preview applies to that visit alone.
- Separate setup from dispatch. Neither activation, retries nor the background worker issues weekly sheets. Remove the former bulk API and service command. Disable any locally scheduled copy of the old bulk command before upgrading.
- Keep the original planning month and week on completed sheets. Show final approved records to the head and keep submission history available to the planner.
- Deploy both halves together. API 8, core 13, optional OEE 1 and runtime dependencies stay unchanged.

## R6-PM.2 — 48-week PM calendar

- Show each PM form once by default, with a separate equipment view. Distinguish proposed, scheduled and issued visits.
- Interpret 15, 30, 45, 60 and 90 days on source forms as 2, 4, 6, 8 and 12 planning weeks. Preserve stored exact dates, manual weeks, year-specific exceptions and issued visits.
- Compare an eligible single-equipment plan with a private reference in the browser. Review changes in a draft before saving. See [PM scheduling](docs/features.md#schedule-a-pm-form).
- Keep API 8, PostgreSQL core 13 and optional OEE 1. No migration or PM reimport is required on verified core 13.

## rc13 revision 6 - Operational fixes and data continuity (2026-12-18)

- Correct time and parts on a submitted report with its original archived equipment. Preserve its recorded hall and reject inconsistent targets.
- Identify active PM plans with an ineligible supervisor and let the technical head reassign future visits with a reason. Existing issued work stays intact. Bulk setup reads selected plans together, retaining per-plan conflicts and replay protection.
- Use the issuance date policy when editing legacy plans. Isolate invalid rows from valid due work and record the reason without automatically changing the affected source documents.
- Keep OEE edits across delayed responses, preserve a preview after equivalent number formatting and batch asset labels by count and URL length. The approved CIP rule and final-sheet reporting policy stay in place.
- Expose core readiness at `/api/ready`. Show the backend revision, optional OEE installation status and the last successful PM scheduler scan in Settings for authorized roles.
- Defer incomplete archive checks after a hash timeout without starting a premature backup. Missing or changed files remain actionable. Scheduled backups still run on time.
- Compare table counts and digests before and after a paused switch using `backend/tools/check_continuity.py`. PostgreSQL core 13, OEE 1, API 8, schema SQL and dependency pins are unchanged.
- Move the work-report workflow suite to disposable PostgreSQL fixtures. Align legacy checks and OEE instructions with core 13.

## rc13 revision 5 - PM planning and execution (2026-12-14)

- Choose a custom interval while designing a new PM sheet or editing its execution plan. The first proposed week starts on an eligible Saturday.
- Change one Persian year's visits on day, week, month or manual plans. Keep the underlying pattern, selected calendar year and future individual start dates.
- Show a warning before a midweek activation would skip a visit that is still open.
- Scan at Tehran midnight and process multiple batches on the same pass. Supervisors can filter outstanding PM sheets by their current execution window.
- Enter inspection results as text or readings. Preserve archived headings, previous results and personnel scoring.
- Use matching backend and frontend builds with `pm-year-weeks-v1`. No changes to PostgreSQL core schema 13, optional OEE schema 1 or dependency pins.

## rc13 revision 4 - PM scheduling (2026-12-13)

- Support exact day intervals and first dates across creation, setup, review, annual display, previous-work checks and issuance.
- Allow the technical head to approve manual calendar weeks for restricted sheets. Preserve meter warnings and require an explicit calendar decision.
- Support single-year week changes on weekly and monthly rules. Keep earlier plan revisions and issued orders intact.
- Refresh the setup list after partial activation. Display the actual recurrence and missing equipment codes. Add a read-only PM setup diagnostic.
- Add per-activity results for imported lubrication forms lacking answer fields. Preserve originals.
- Require the matching client and backend with `pm-exact-days-v1`. Core PostgreSQL 13, optional OEE 1 and dependency pins are unchanged.

## rc13 revision 3 - Maintenance locations (2026-12-02)

- Manage onsite and offsite locations, assign equipment to them, and archive and restore locations and equipment.
- Record Assigned Work and location-only Projects at an active location without requiring equipment. Preserve recorded report locations when equipment later moves.
- Apply the additive PostgreSQL core 12-to-13 migration before starting this revision.

## rc13 revision 2 - PM setup follow-up (2026-12-02)

- Allow the technical head to confirm a complete PM plan from the setup review list. Reload the persisted readiness status, count and remaining blockers after saving.
- Keep PM plan confirmation and schedule activation separate. Apply the same equipment and calendar checks when preparing a plan and when assessing its readiness.

## rc13 revision 2 - PostgreSQL and upgrade follow-up (2026-11-30)

- Use PostgreSQL for current schema-11 and schema-12 SQL and integration tests. Keep historical SQLite fixtures for legacy snapshot compatibility.
- Use the root README as the entry point for deployment and references. Preserve the release bytes when Git checks out files on Windows or Linux so manifest verification can use the same checksums.
- Use API 8, core schema 12 and optional OEE 1. An existing verified core-12 installation uses the [deployment guide](deploy/README.md#update-the-working-installation) and skips core migration SQL.

## rc13 revision 2 - verification follow-up (2026-11-26)

- Retry confirmed PostgreSQL serialization/deadlock aborts up to six times with bounded randomized backoff. Rollback and connection disposal remain mandatory; uncertain commit outcomes are never replayed.
- Keep the archived schema-8 reset-copy helper on its frozen schema-8 contract. Reject incomplete historical guards before copying configuration; this helper is not the rc12 update procedure.
- Repair the test-report destination and distinguish passing, failing, empty and skipped runs, including class hooks and subtests. Use an owned temporary release-test directory and an explicit PDF-inspection dependency check.
- Complete the rc12 preservation, staged source switch, manual startup, health, acceptance and rollback instructions. Pause PM scheduling and automatic backups during validation, then restore the approved settings deliberately.
- Clarify optional OEE diagnosis, installation only when absent, runtime permissions and preservation of existing lines/sheets. Remove unavailable archive references and correct the current configuration paths.

The 2026-11-29 runbook review also replaces older rc12 diagnostic advice: select the literal private configuration without shell execution, separate runtime and owner authentication, inspect effective privileges, and require rc13/API 8/core 12 health. Application privilege guards remain enforced.

Application version/revision, API 8, core schema 12 and optional OEE 1 are unchanged. Identify this follow-up by its full Git commit SHA. Local checks do not establish company-server acceptance.

## rc13 - delivery revision 2 (2026-11-22)

- Refine the management layout and preserve the five work categories plus the combined chart.
- Open an individual's completed activity by hall within the selected performance period.
- Improve supervisor grade entry and decision guidance for eligible and legacy reports.
- Review PM plans and issued responsibility before applying explicit audited changes. Support new PM forms for configured units.
- Load historical activity reports when opened or requested. Refresh cached frontend assets with the new delivery.
- Use the same API version, core schema and OEE module as rc13 revision 1. Use the deployment guide to update from rc12.

## rc13 - delivery revision 1 (2026-11-21)

- Compact the management page and put secondary information behind expandable controls. Show recognizable report details in place of generated identifiers.
- Add separate Corrective Maintenance (CM) and hall-level Assigned Work categories to work registration. Existing project records retain their category.
- Report completed work across all categories or one chosen category, grouped by hall or line. Open a chart bar to review the work, participants and consumed parts.
- Use API 8 and core schema 12 with explicit owner migration 11-to-12. Optional OEE remains module version 1.

## rc12 - delivery revision 4 (2026-11-16)

- Separate PM technical classification from the responsible execution team. Head/manager can correct future plan ownership and untouched issued routing; the assigned team can execute, review and archive the form.
- Add the explicit core-schema 10-to-11 guard upgrade, preserving existing business rows, passwords, issued identities, archives and OEE v1 data.
- Add explicit read-only database/OEE diagnosis; distinguish missing modules, partial installations and runtime grants without automatic activation.
- Move configuration implementation into the installable Python package; retain the existing ASGI entry point and `app.settings` compatibility import.
- Show the selected configuration file, exported override names and effective database login in local preflight. Report controlled configuration errors without printing passwords.
- Consolidate installation and update instructions into one README per area. Archive superseded handoff guides and historical evidence outside the application delivery.
- Remove the obsolete TLS/TOML shell launcher and `/opt` deployment example from the manual Uvicorn workflow.
- Correct source packaging to use the current release metadata, include `.env.example`, exclude private `backend.env` and runtime files, and verify exact archive contents.
- Keep generated benchmark reports under `.build/reports/`, outside source documentation.

Compatibility: backend `2.0.0rc12`, frontend `2.0.0-rc.12`, API 7, core schema 11 and optional OEE 1. A core-10 installation requires the explicit 10-to-11 guard upgrade and matching UI. Preserve the working configuration, database, PM originals and approved scheduling/backup settings.
