"""Local PAK test profiles. Nothing here deploys or connects to an installation."""
import argparse
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
UI = ROOT / "frontend"
PY = [sys.executable, "-B"]
PURE = ("test_pm_cadence", "test_pm_calendar", "test_oee_metrics", "test_oee_cip_report",
        "test_sql_compile_cache", "test_postgres_runtime")
BASIC = (
    "test_pm_cadence_pg",
    "test_pm_weekly_issue",
    "test_pm_results_text",
    "test_supervisor_work.SupervisorWorkTests.test_zero_nine_and_rejected_out_of_range_are_atomic",
    "test_oee_service.OeeServiceCase.test_cip_legacy_day_and_period_report_use_company_timebase_without_rewriting",
    "test_oee_service.OeeServiceCase.test_native_backup_restores_oee_data_and_immutable_revisions",
    "test_data_continuity.ContinuityTests.test_core_and_optional_tables_and_same_count_password_change",
)
EXTENDED = ("test_pm_cadence_pg", "test_pm_weekly_issue", "test_oee_service", "test_data_continuity",
            "test_supervisor_work", "test_pm_results_text", "test_pm_inbox_schedule", "test_pm_governance",
            "test_operational_status", "test_pm_responsibility", "test_review_correction", "test_http_framework")
FOCUSED = """
import unittest
r = unittest.main(module=None, exit=False).result
raise SystemExit(0 if r.testsRun and r.wasSuccessful() and not r.skipped else 1)
"""


def run(label, command, *, cwd=ROOT, extra=None):
    print(f"\n== {label} ==", flush=True)
    env = {k: v for k, v in os.environ.items()
           if not k.upper().startswith(("PAK_", "PG", "DATABASE_URL", "VITE_"))}
    env.update(PYTHONDONTWRITEBYTECODE="1", PYTHONUTF8="1", NO_COLOR="1")
    if extra:
        env.update(extra)
    started = time.monotonic()
    subprocess.run(command, cwd=cwd, env=env, check=True)
    print(f"PASS {label} ({time.monotonic() - started:.1f}s)", flush=True)


def fast():
    run("Python error checks", PY + ["-m", "ruff", "check", "--no-cache",
        "--select", "E9,F63,F7,F82", "backend", "qa", "tools"])
    run("Architecture", PY + ["qa/architecture.py"])
    if (ROOT / ".agents").exists():
        run("Project skill contracts", PY + ["qa/validate_skills.py"])
    else:
        print("Local assistant skills are not bundled in the public source. Skipping only their metadata check.")
    run("QA safety and watcher behavior", PY + ["qa/test_harness.py"])
    paths = [str(ROOT / "backend" / name) for name in ("src", "tests", "tools")]
    paths.append(os.environ.get("PYTHONPATH", ""))
    run("Backend unit tests", PY + ["-c", FOCUSED, *PURE], cwd=ROOT / "backend",
        extra={"PYTHONPATH": os.pathsep.join(filter(None, paths))})
    tests = sorted(str(test.relative_to(UI)) for test in (UI / "tests").glob("*.test.mjs"))
    if not tests:
        raise RuntimeError("No frontend unit tests found")
    run("Frontend unit tests", ["node", "--test", "--test-isolation=none", *tests], cwd=UI)


def ui():
    # Build outside the committed dist. Route every browser request to local files or fixtures.
    with tempfile.TemporaryDirectory(prefix="pak-ui-") as directory:
        out = Path(directory) / "dist"
        run("TypeScript", ["node", "node_modules/typescript/bin/tsc", "--noEmit"], cwd=UI)
        run("Temporary production build", ["node", "node_modules/vite/bin/vite.js", "build",
            "--configLoader", "native", "--outDir", str(out), "--emptyOutDir", "--mode", "production",
            "--logLevel", "warn"], cwd=UI, extra={"PAK_BUILD_IN_PROCESS": "1"})
        parser_env = {"CHROME_BIN": os.environ.get("PAK_CHROMIUM_PATH", "")}
        playwright = ROOT / "qa/browser/node_modules/playwright"
        if playwright.is_dir():
            parser_env["PLAYWRIGHT_DIR"] = str(playwright)
        run("Chromium XLSX parser", ["node", "--test", "--test-isolation=none",
            "tests/oee-workbook.browser.cjs"], cwd=UI, extra=parser_env)
        run("Chromium with synthetic API", ["node", "--test", "--test-isolation=none",
            "browser.test.cjs"], cwd=ROOT / "qa/browser",
            extra={"PAK_QA_DIST": str(out), "PAK_CHROMIUM_PATH": os.environ.get("PAK_CHROMIUM_PATH", "")})


def snapshot():
    paths = []
    for name in ("backend/app", "backend/src", "backend/tests", "backend/tools", "backend/schema",
                 "frontend/src", "frontend/tests", "qa", ".agents/skills"):
        for parent, directories, files in os.walk(ROOT / name):
            directories[:] = [d for d in directories if d not in {"node_modules", "__pycache__", "seed",
                              "pm-originals", "backups", "logs", "test-data"} and not d.startswith(".")]
            for filename in files:
                p = Path(parent) / filename
                if p.suffix in {".ts", ".tsx", ".css", ".py", ".sql", ".cjs", ".mjs", ".yaml", ".md"}:
                    paths.append(p)
    paths.extend(UI / f for f in ("package.json", "pnpm-lock.yaml", "vite.config.mjs", "tsconfig.json"))
    result = {}
    for p in paths:
        try:
            if not p.is_symlink():
                result[p] = p.stat().st_mtime_ns
        except FileNotFoundError:
            pass
    return result


def watch():
    # One runner, no concurrent builds. Preserve edits made during the previous run.
    previous = None
    while True:
        current = snapshot()
        if current != previous:
            time.sleep(0.7)
            if snapshot() != current:
                continue
            previous = current
            try:
                fast()
                print("\nFAST CHECKS PASSED", flush=True)
            except (subprocess.CalledProcessError, RuntimeError, OSError) as exc:
                print(f"\nFAILED. Correct the error and save. {exc}", flush=True)
            print("Watching PAK. Ctrl+C to stop.", flush=True)
        time.sleep(3)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("profile", choices=["fast", "ui", "watch", "check", "extended", "release"])
    parser.add_argument("--runtime", help="Local PostgreSQL 18 root containing bin/ (not a data directory)")
    args = parser.parse_args()
    if args.profile == "watch":
        return watch()
    if args.profile == "release":
        run("Delivery integrity", PY + ["tools/verify_source.py"])
    database = args.profile in ("check", "extended", "release")
    if database and not args.runtime:
        parser.error("--runtime is required for PostgreSQL profiles")
    if args.profile != "ui":
        fast()
    if args.profile != "fast":
        ui()
    if database:
        cases = BASIC if args.profile == "check" else EXTENDED
        run("Isolated PostgreSQL", PY + ["qa/pg.py", "--runtime", args.runtime, *cases])
    print(f"\nPASS: PAK {args.profile} (local only)")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        raise SystemExit(130)
    except (subprocess.CalledProcessError, RuntimeError, OSError) as exc:
        print(f"\nFAILED: {exc}", file=sys.stderr)
        raise SystemExit(1)
