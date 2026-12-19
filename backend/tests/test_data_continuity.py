"""Acceptance for the offline release comparison on synthetic PostgreSQL only."""
from pathlib import Path
import tempfile
import unittest
from importlib.util import module_from_spec, spec_from_file_location
from pak_maintenance.database import Database
from pak_maintenance.oee_migration import enable_oee
from pg_test_support import fresh_database


def tool():
    path = Path(__file__).absolute().parents[1] / "tools/check_continuity.py"
    spec = spec_from_file_location("check_continuity", path)
    module = module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class ContinuityTests(unittest.TestCase):
    def test_existing_record_is_never_replaced(self):
        check = tool()
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "before.json"
            check.record(path, {"original": 1})
            before = path.read_bytes()
            with self.assertRaises(FileExistsError):
                check.record(path, {"replacement": 1})
            self.assertEqual(path.read_bytes(), before)

    def test_core_and_optional_tables_and_same_count_password_change(self):
        config, owner = fresh_database(self, prefix="continuity")
        db = Database(config)
        check = tool()
        with db.transaction() as c:
            c.execute("""INSERT INTO users(id,code,name,role,specialty,active,password_hash,session_epoch)
                         VALUES('person','p1','synthetic identity','head','',1,'private verifier',0)""")
        before = check.capture(db)
        self.assertEqual(len(before["tables"]), 33)
        self.assertNotIn("private verifier", str(before))
        self.assertNotIn("synthetic identity", str(before))
        self.assertEqual(before, check.capture(db))
        with db.transaction() as c:
            c.execute("UPDATE users SET password_hash='modified verifier' WHERE id='person'")
        after = check.capture(db)
        self.assertEqual(check.changes(before, after), ["users"])
        self.assertEqual(after["tables"]["users"]["rows"], 1)
        enable_oee(owner, runtime_user=db.config.user)
        with_module = check.capture(db)
        self.assertEqual(len(with_module["tables"]), 37)
        self.assertIn("oee_sheets", check.changes(after, with_module))
        self.assertEqual(with_module, check.capture(db))

    def test_row_visibility_policy_cannot_hide_data_from_comparison(self):
        config, owner = fresh_database(self, prefix="visibility")
        from psycopg.errors import InsufficientPrivilege
        db = Database(config)
        with db.transaction() as c:
            c.execute("""INSERT INTO users(id,code,name,role,specialty,active,password_hash,session_epoch)
                         VALUES('hidden','h1','synthetic identity','head','',1,'private verifier',0)""")
        with owner.transaction() as c:
            c.execute("ALTER TABLE users ENABLE ROW LEVEL SECURITY")
        with self.assertRaises(InsufficientPrivilege):
            tool().capture(db)

    def test_release_and_ui_paths_cannot_receive_private_reference(self):
        check = tool()
        with tempfile.TemporaryDirectory() as folder:
            desktop = Path(folder)
            release = desktop / "PAK-Project"
            release.mkdir()
            (release / "RELEASE.json").write_text("{}")
            for backend in [release / "backend", desktop / "backend"]:
                for public in (release, release / "frontend/dist", desktop / "UI", backend):
                    with self.assertRaises(ValueError):
                        check.private_path(public / "before.json", backend)
                private = desktop / "PAK-data/backups/before.json"
                self.assertEqual(check.private_path(private, backend), private.absolute())
