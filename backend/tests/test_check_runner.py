"""The public-source test command must always leave honest local evidence."""
from contextlib import redirect_stderr, redirect_stdout
from io import StringIO
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
from textwrap import indent
import unittest
from unittest.mock import patch
from uuid import uuid4

LOCATION = Path(__file__).resolve().parents[1] / "tools" / "run_checks.py"
SPEC = importlib.util.spec_from_file_location("pak_check_runner_tests", LOCATION)
runner = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(runner)

EVIDENCE_MODULES = {
    "test_postgresql_integration": "realPostgreSQLTested",
    "test_http_framework": "realHTTPFrameworkTested",
    "test_uvicorn_transport": "realTCPAndTLSTested",
}
PASSING_CASE = """
class PassingCase(unittest.TestCase):
    def test_pass(self):
        pass
"""


class CheckRunnerTests(unittest.TestCase):
    def execute(self, statement, *, pattern=None, module_name=None, extra_source=""):
        with tempfile.TemporaryDirectory(prefix="pak-check-command-") as temporary:
            root = Path(temporary)
            (root / "tests").mkdir()
            name = (module_name or "test_command_" + uuid4().hex) + ".py"
            (root / "tests" / name).write_text(
                "import unittest\nclass SyntheticCase(unittest.TestCase):\n"
                "    def test_generated_fixture(self):\n" + indent(statement, "        ") + "\n" + extra_source,
                encoding="utf-8")
            with patch.object(runner, "PROJECT", root), patch.object(sys, "path", list(sys.path)), \
                    patch.dict(sys.modules), redirect_stderr(StringIO()), redirect_stdout(StringIO()):
                sys.modules.pop(name[:-3], None)
                status = runner.main(["--pattern", pattern or name])
            report = json.loads((root / ".build" / "reports" / "verification-results.json").read_text(encoding="utf-8"))
            self.assertFalse((root / "docs").exists())
            return status, report

    def test_command_creates_report_when_public_docs_directory_is_absent(self):
        status, report = self.execute("self.assertEqual(2 + 2, 4)")
        self.assertEqual(status, 0)
        self.assertEqual(report["testsRun"], 1)
        self.assertTrue(report["successful"])
        self.assertTrue(report["complete"])

    def test_failure_is_recorded_and_returns_nonzero(self):
        status, report = self.execute("self.fail('Synthetic failure')")
        self.assertEqual(status, 1)
        self.assertEqual(report["failures"], 1)
        self.assertFalse(report["successful"])
        self.assertFalse(report["complete"])

    def test_empty_selection_cannot_be_reported_as_success(self):
        status, report = self.execute("pass", pattern="absent_tests_*.py")
        self.assertEqual(status, 1)
        self.assertEqual(report["testsRun"], 0)
        self.assertFalse(report["successful"])
        self.assertFalse(report["complete"])

    def test_skipped_case_is_visible_and_not_a_complete_run(self):
        status, report = self.execute("self.skipTest('Synthetic missing prerequisite')")
        self.assertEqual(status, 0)
        self.assertEqual(report["skippedCount"], 1)
        self.assertTrue(report["successful"])
        self.assertFalse(report["complete"])
        self.assertIn("Synthetic missing prerequisite", report["skipped"][0]["reason"])

    def test_real_evidence_flags_require_a_passing_matching_module(self):
        for module, flag in EVIDENCE_MODULES.items():
            with self.subTest(module=module):
                status, report = self.execute("pass", module_name=module)
                self.assertEqual(status, 0)
                self.assertTrue(report[flag])
                for other_flag in set(EVIDENCE_MODULES.values()) - {flag}:
                    self.assertFalse(report[other_flag])

    def test_failure_error_or_skip_blocks_evidence_even_when_another_case_passes(self):
        for module, flag in EVIDENCE_MODULES.items():
            for statement, outcome in (("self.fail('Synthetic failure')", "failures"),
                                       ("raise RuntimeError('Synthetic error')", "errors"),
                                       ("self.skipTest('Synthetic prerequisite')", "skipped")):
                with self.subTest(module=module, outcome=outcome):
                    _, report = self.execute(statement, module_name=module, extra_source=PASSING_CASE)
                    self.assertEqual(report["moduleResults"][module]["passed"], 1)
                    self.assertEqual(report["moduleResults"][module][outcome], 1)
                    self.assertFalse(report[flag])

    def test_class_hook_skip_and_error_are_attributed_to_the_matching_module(self):
        for module, flag in EVIDENCE_MODULES.items():
            for hook, statement, outcome in (("setUpClass", "raise unittest.SkipTest('Synthetic prerequisite')", "skipped"),
                                              ("tearDownClass", "raise RuntimeError('Synthetic cleanup error')", "errors")):
                extra = ("\nclass HookCase(unittest.TestCase):\n    @classmethod\n    def " + hook + "(cls):\n" +
                         indent(statement, "        ") + "\n    def test_pass(self):\n        pass\n")
                with self.subTest(module=module, hook=hook):
                    _, report = self.execute("pass", module_name=module, extra_source=extra)
                    self.assertGreater(report["moduleResults"][module]["passed"], 0)
                    self.assertEqual(report["moduleResults"][module][outcome], 1)
                    self.assertFalse(report[flag])

    def test_failed_or_skipped_subtests_block_evidence_even_when_another_case_passes(self):
        for module, flag in EVIDENCE_MODULES.items():
            for statement, outcome in (("self.fail('Synthetic subtest failure')", "failures"),
                                       ("raise RuntimeError('Synthetic subtest error')", "errors"),
                                       ("self.skipTest('Synthetic subtest prerequisite')", "skipped")):
                with self.subTest(module=module, outcome=outcome):
                    _, report = self.execute("with self.subTest():\n    " + statement,
                                             module_name=module, extra_source=PASSING_CASE)
                    self.assertEqual(report["moduleResults"][module]["passed"], 1)
                    self.assertEqual(report["moduleResults"][module][outcome], 1)
                    self.assertFalse(report[flag])
