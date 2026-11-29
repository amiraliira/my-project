"""Repeatable local verification; never downloads or uses company data.

Real loopback TLS transport and isolated PostgreSQL tests are opt-in through
their explicit QA configuration. No company service or host policy is changed.
"""
from collections import defaultdict
import argparse
from datetime import datetime, timezone
import hashlib
import importlib.util
from importlib import metadata
import json
from pathlib import Path
import platform
import sqlite3
import ssl
import sys
import time
import unittest

PROJECT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PROJECT / "src"))


def source_manifest():
    files = {}
    for directory in ("src", "schema", "tools", "tests"):
        for path in sorted((PROJECT / directory).rglob("*")):
            if path.is_file() and path.suffix in {".py", ".json", ".sql"} and not any(p.startswith(".") or p == "__pycache__" for p in path.relative_to(PROJECT).parts):
                files[path.relative_to(PROJECT).as_posix()] = hashlib.sha256(path.read_bytes()).hexdigest()
    for name in ("pyproject.toml", "README.md", "requirements.lock"):
        if not (PROJECT / name).is_file():
            continue
        files[name] = hashlib.sha256((PROJECT / name).read_bytes()).hexdigest()
    digest = hashlib.sha256(json.dumps(files, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    return files, digest


def test_module(test):
    if isinstance(test, unittest.TestCase):
        # A skipped subtest is reported through its wrapper, not its parent.
        return type(getattr(test, "test_case", test)).__module__
    # unittest uses a holder for class/module setup, teardown and skip outcomes.
    hook, separator, target = test.id().partition(" (")
    if separator and target.endswith(")"):
        identity = target[:-1]
        if hook in ("setUpClass", "tearDownClass"):
            return identity.rpartition(".")[0]
        if hook in ("setUpModule", "tearDownModule"):
            return identity
    return type(test).__module__


def module_passed(result, name):
    counts = result.modules.get(name, {})
    return counts.get("passed", 0) > 0 and not any(
        counts.get(outcome, 0) for outcome in ("failures", "errors", "skipped"))


class CountingResult(unittest.TextTestResult):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.modules = defaultdict(lambda: dict(tests=0, passed=0, failures=0, errors=0, skipped=0))

    def startTest(self, test):
        self.modules[test_module(test)]["tests"] += 1
        super().startTest(test)

    def addSuccess(self, test):
        self.modules[test_module(test)]["passed"] += 1
        super().addSuccess(test)

    def addFailure(self, test, err):
        self.modules[test_module(test)]["failures"] += 1
        super().addFailure(test, err)

    def addError(self, test, err):
        self.modules[test_module(test)]["errors"] += 1
        super().addError(test, err)

    def addSkip(self, test, reason):
        self.modules[test_module(test)]["skipped"] += 1
        super().addSkip(test, reason)

    def addSubTest(self, test, subtest, err):
        if err is not None:
            outcome = "failures" if issubclass(err[0], test.failureException) else "errors"
            self.modules[test_module(test)][outcome] += 1
        super().addSubTest(test, subtest, err)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pattern", default="test_*.py", help="unittest discovery pattern; defaults to all backend tests")
    arguments = parser.parse_args(argv)
    started = time.monotonic()
    suite = unittest.TestLoader().discover(str(PROJECT / "tests"), pattern=arguments.pattern)
    result = unittest.TextTestRunner(verbosity=2, resultclass=CountingResult).run(suite)
    files, digest = source_manifest()
    report = {
        "timestampUtc": datetime.now(timezone.utc).isoformat(),
        "python": platform.python_version(), "sqlite": sqlite3.sqlite_version, "openssl": ssl.OPENSSL_VERSION,
        "testsRun": result.testsRun, "failures": len(result.failures), "errors": len(result.errors),
        "skipped": [{"test": str(test), "reason": reason} for test, reason in result.skipped],
        "successful": result.wasSuccessful() and result.testsRun > 0,
        "complete": result.wasSuccessful() and result.testsRun > 0 and not result.skipped,
        "testPattern": arguments.pattern,
        "skippedCount": len(result.skipped),
        "durationSeconds": round(time.monotonic() - started, 3),
        "liveCompanyDataWritten": False, "companyServerModified": False,
        "dependencyAvailability": {name: importlib.util.find_spec(name) is not None for name in ("fastapi", "starlette", "uvicorn", "psycopg")},
        "realPostgreSQLTested": module_passed(result, "test_postgresql_integration"),
        "realHTTPFrameworkTested": module_passed(result, "test_http_framework"),
        "realTCPAndTLSTested": module_passed(result, "test_uvicorn_transport"),
        "moduleResults": dict(result.modules),
        "dependencyVersions": {name: metadata.version(name) for name in ("fastapi", "starlette", "uvicorn", "psycopg", "tzdata") if importlib.util.find_spec(name) is not None},
        "productionAccepted": False, "sourceManifestSha256": digest,
        "sourceFiles": files,
    }
    report_directory = PROJECT / ".build" / "reports"
    report_directory.mkdir(parents=True, exist_ok=True)
    report_path = report_directory / "verification-results.json"
    report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"report": str(report_path), "testsRun": result.testsRun,
        "failures": len(result.failures), "errors": len(result.errors),
        "skipped": len(result.skipped), "successful": report["successful"],
        "complete": report["complete"]}, sort_keys=True))
    return 0 if report["successful"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
