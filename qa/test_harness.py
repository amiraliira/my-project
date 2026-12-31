"""Tests for the local gates themselves. No database or browser involved."""
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import architecture
import run


class HarnessTests(unittest.TestCase):
    def test_watch_coalesces_writes_and_notices_edits_during_tests(self):
        # The file changed during debounce, then changed again during the first run.
        with (patch.object(run, "snapshot", side_effect=[1, 2, 2, 2, 3, 3, 3, KeyboardInterrupt]),
              patch.object(run.time, "sleep"),
              patch.object(run, "fast") as fast,
              patch("builtins.print"),
              self.assertRaises(KeyboardInterrupt)):
            run.watch()
        self.assertEqual(fast.call_count, 2)

    def test_normal_profiles_drop_inherited_database_and_deployment_options(self):
        foreign = dict(PAK_DB_HOST="invalid", PAK_POSTGRES_TEST_CONFIG="invalid",
                       PGSERVICE="invalid", DATABASE_URL="invalid", VITE_API_URL="invalid")
        with patch.dict(os.environ, foreign), patch.object(run.subprocess, "run") as process:
            with patch("builtins.print"):
                run.run("fixture", ["no-execution"])
        self.assertFalse(set(process.call_args.kwargs["env"]).intersection(foreign))

    def test_nested_import_is_detected_and_documents_are_ignored(self):
        with tempfile.TemporaryDirectory() as temp, patch.object(architecture, "ROOT", Path(temp)):
            folder = Path(temp, "backend/app")
            folder.mkdir(parents=True)
            (folder / "example.py").write_text("def open_store():\n    import sqlite3 as db\n", encoding="utf-8")
            (folder / "notes.py").write_text("# import sqlite3\n", encoding="utf-8")
            self.assertEqual(list(architecture.sqlite_modules()), ["backend/app/example.py"])

    def test_architecture_detects_static_cycle(self):
        with tempfile.TemporaryDirectory() as temp, patch.object(architecture, "PACKAGE", Path(temp)):
            Path(temp, "a.py").write_text("from . import b\n", encoding="utf-8")
            Path(temp, "b.py").write_text("from .a import f\n", encoding="utf-8")
            self.assertEqual(set(architecture.inventory()["topLevelCycle"]), {"a", "b"})


if __name__ == "__main__":
    unittest.main()
