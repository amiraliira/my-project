"""Read-only readiness, optional module state and backup verification behaviour."""
import hashlib
from datetime import datetime, timezone
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from pak_maintenance.backup import BackupService, Snapshot
from pak_maintenance.oee_migration import enable_oee
import test_api_integration as api


class ReadinessTests(unittest.TestCase):
    password = api.ApiIntegrationTests.password
    setUpClass = classmethod(api.ApiIntegrationTests.setUpClass.__func__)
    setUp = api.ApiIntegrationTests.setUp
    tearDown = api.ApiIntegrationTests.tearDown
    request = api.ApiIntegrationTests.request
    login = api.ApiIntegrationTests.login

    def test_outage_and_recovery_without_affecting_liveness(self):
        with patch.object(self.services.db, "_open", side_effect=ConnectionError("private connection detail")):
            self.assertEqual(self.request("GET", "/api/health").payload["status"], "ok")
            result = self.request("GET", "/api/ready")
            self.assertEqual(result.status, 503)
            self.assertEqual(result.payload, {"status": "unavailable"})
        ready = self.request("GET", "/api/ready")
        self.assertEqual(ready.status, 200)
        self.assertEqual(ready.payload, {"status": "ready"})
        self.assertEqual(self.request("HEAD", "/api/ready").status, 200)

    def test_wrong_core_marker_fails_readiness(self):
        with self.owner.transaction() as c:
            c.execute("UPDATE schema_version SET version=12")
        self.assertEqual(self.request("GET", "/api/ready").status, 503)

    def test_optional_module_visible_separately_and_no_automatic_install(self):
        self.login("head")
        def settings():
            return self.request("GET", "/api/settings", actor="head").payload
        self.assertEqual(settings()["oeeState"], "absent")
        self.assertEqual(settings()["packageRevision"], 6)
        self.assertEqual(self.request("GET", "/api/ready").status, 200)
        enable_oee(self.owner, runtime_user=self.services.db.config.user)
        self.assertEqual(settings()["oeeState"], "installed")
        self.assertEqual(self.request("GET", "/api/ready").status, 200)

    def test_incomplete_oee_does_not_break_core(self):
        self.login("admin")
        with self.owner.transaction() as c:
            c.execute("CREATE TABLE public.oee_module(version integer)")
        state = self.request("GET", "/api/settings", actor="admin").payload
        self.assertEqual(state["oeeState"], "check")
        self.assertEqual(self.request("GET", "/api/ready").status, 200)


class ArchiveCheckTests(unittest.TestCase):
    def setUp(self):
        root = tempfile.TemporaryDirectory()
        self.addCleanup(root.cleanup)
        db = SimpleNamespace(config=SimpleNamespace(provider="postgresql", database="synthetic", host="127.0.0.1", port=5432))
        with patch("pak_maintenance.postgres_backup.executable_path", return_value="unused"):
            self.service = BackupService(db, Path(root.name), automatic_enabled=True, interval_hours=24)
        self.latest = Path(root.name) / (self.service._prefix + "20261216T090000-" + "a" * 32 + ".dump")
        self.content = b"synthetic archive"
        self.latest.write_bytes(self.content)
        snapshot = Snapshot(self.latest, len(self.content), hashlib.sha256(self.content).hexdigest(),
                            datetime.now(timezone.utc))
        with patch.object(self.service, "_create_snapshot", return_value=snapshot):
            self.service.run_automatic_if_due()

    def test_timeout_preserves_backup_and_defers_reverification(self):
        with patch.object(self.service, "_hash_file", side_effect=TimeoutError("synthetic slow media")), \
                patch.object(self.service, "_create_snapshot", side_effect=AssertionError("premature snapshot")):
            self.assertIsNone(self.service.run_automatic_if_due())
        self.assertTrue(self.service.status()["lastError"])
        self.assertIsNone(self.service.run_automatic_if_due())
        self.assertTrue(self.service.status()["lastError"])
        self.assertEqual(self.latest.read_bytes(), self.content)
        with patch("pak_maintenance.backup.time.monotonic", return_value=10**14):
            self.assertIsNone(self.service.run_automatic_if_due())
        self.assertFalse(self.service.status()["lastError"])

    def test_missing_archive_during_backoff_is_not_silently_accepted(self):
        with patch.object(self.service, "_hash_file", side_effect=TimeoutError), \
                patch.object(self.service, "_create_snapshot", side_effect=AssertionError("premature snapshot")):
            self.assertIsNone(self.service.run_automatic_if_due())
        self.latest.unlink()
        with patch.object(self.service, "_create_snapshot", side_effect=RuntimeError("replacement requested")):
            with self.assertRaisesRegex(RuntimeError, "replacement requested"):
                self.service.run_automatic_if_due()


class SchedulerStatusTests(unittest.TestCase):
    def test_failure_retains_last_success_and_recovery_clears_error(self):
        from pak_maintenance.application import Scheduler
        services = SimpleNamespace(pm=SimpleNamespace(has_due=lambda instant: False),
                                   work=SimpleNamespace(generate_pm=lambda: 0))
        scheduler = Scheduler(services)
        self.assertIsNone(scheduler.status()["lastSuccessAt"])
        scheduler.tick()
        stamp = scheduler.status()["lastSuccessAt"]
        self.assertTrue(stamp)
        with patch.object(services.work, "generate_pm", side_effect=ValueError("private value")):
            with self.assertRaises(ValueError):
                scheduler.tick()
        state = scheduler.status()
        self.assertEqual(stamp, state["lastSuccessAt"])
        self.assertTrue(state["failed"])
        self.assertNotIn("private value", str(state))
        scheduler.tick()
        self.assertFalse(scheduler.status()["failed"])
