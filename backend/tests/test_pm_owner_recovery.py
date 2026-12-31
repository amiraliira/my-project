"""Lost ownership must remain visible and recoverable without rewriting any visit."""
from datetime import timedelta
import unittest
from unittest.mock import patch
from uuid import uuid4

from pak_maintenance.common import ApiError
from pak_maintenance.master_data import MasterDataService
import test_pm_service as fixtures
from test_pm_service import INSTANT
from pm_test_issue import release_week


class OwnerRecoveryTests(unittest.TestCase):
    setUp = fixtures.PmTests.setUp
    tearDown = fixtures.PmTests.tearDown
    custom = fixtures.PmTests.custom
    activate = fixtures.PmTests.activate

    def disable_owner(self):
        old = self.users["sm"]
        MasterDataService(self.db).save_user(
            self.users["admin"],
            dict(code="sm", name="sm", role=old.role, specialty=old.specialty, active=False, version=0),
            "sm",
        )

    def test_inactive_owner_is_flagged_and_due_visit_transfers_exactly_once(self):
        plan = self.activate(slots=[dict(month=7, week=1)])
        self.assertTrue(self.pm.has_due(INSTANT))
        self.disable_owner()
        self.assertFalse(self.pm.has_due(INSTANT))
        self.assertEqual(self.pm.generate(INSTANT), 0)
        head = self.users["head"]
        summary = self.setup.get(head, summary=True)
        self.assertNotIn("items", summary)
        self.assertEqual(summary["summary"].get("supervisorBlocked"), 1)
        full = self.setup.get(head)
        self.assertEqual(summary["summary"], full["summary"])
        item, = full["items"]
        self.assertTrue(item["needsSupervisorTransfer"])
        self.assertFalse(item["ready"])
        self.assertEqual(item["previousSupervisorName"], "sm")
        self.assertEqual(item["supervisorId"], "sm")
        with self.assertRaises(ApiError) as err:
            self.pm.edit_plan(head, plan["id"], dict(plan, supervisorId="se", reason="Replace owner"), INSTANT)
        self.assertEqual(err.exception.status, 409)
        self.assertIn("اصلاح مسئول", str(err.exception))

        change = dict(version=item["version"], previousSupervisorId=item["supervisorId"],
                      supervisorId="se", reason="Replacement across teams")
        for actor in ("admin", "sm2"):
            with self.assertRaises(ApiError) as denied:
                self.pm.transfer_plan_responsibility(self.users[actor], plan["id"], change)
            self.assertEqual(denied.exception.status, 403)
        self.pm.transfer_plan_responsibility(head, item["planId"], change)
        with self.assertRaises(ApiError) as stale:
            self.pm.transfer_plan_responsibility(head, item["planId"], change)
        self.assertEqual(stale.exception.status, 409)
        self.assertEqual(self.setup.get(head, summary=True)["summary"]["supervisorBlocked"], 0)
        self.assertEqual([self.pm.generate(INSTANT), self.pm.generate(INSTANT)], [1, 0])
        self.assertEqual(self.pm.tasks(self.users["se"], instant=INSTANT)["total"], 1)
        with self.db.transaction(write=False) as c:
            self.assertEqual(c.scalar("SELECT supervisor_id FROM pm_weekly_occurrences"), "se")
            self.assertEqual(c.scalar("SELECT COUNT(*) FROM audit WHERE action="
                                      "'transfer-weekly-pm-plan-responsibility'"), 1)

    def test_alert_keeps_old_visits_and_does_not_count_inactive_plans(self):
        self.custom(title="Unscheduled template")
        plan = self.activate(slots=[dict(month=7, week=1), dict(month=8, week=1)])
        self.assertEqual(self.pm.generate(INSTANT), 1)
        with self.db.transaction(write=False) as c:
            existing = c.one("SELECT * FROM pm_weekly_occurrences")
        self.disable_owner()
        state = self.setup.build(INSTANT)
        self.assertEqual(state["summary"].get("supervisorBlocked"), 1)
        self.assertEqual([x["planId"] for x in state["items"] if x["needsSupervisorTransfer"]], [plan["id"]])
        self.pm.transfer_plan_responsibility(
            self.users["head"], plan["id"], dict(version=plan["version"], previousSupervisorId="sm",
                                                 supervisorId="sm2", reason="New owner"),
        )
        self.assertEqual(self.pm.generate(INSTANT + timedelta(days=30)), 1)
        with self.db.transaction(write=False) as c:
            rows = c.query("SELECT * FROM pm_weekly_occurrences ORDER BY start_utc")
        self.assertEqual(rows[0], existing)
        self.assertEqual(rows[1]["supervisor_id"], "sm2")

    def test_bulk_activation_uses_one_read_snapshot_and_preserves_partial_success_and_replay(self):
        head = self.users["head"]
        selected = []
        for i in range(7):
            template = self.custom(title=f"Valve {i}")
            plan = self.pm.edit_plan(head, template["planId"], dict(
                version=1, reason="Checked", assetId="a1", supervisorId="sm",
                startDate="2026-09-23", slots=[dict(month=7, week=1)], active=False, mappingConfirmed=True,
            ), INSTANT)
            selected.append(dict(id=plan["id"], version=plan["version"]))
        selected[-1]["version"] -= 1
        data = dict(requestKey=str(uuid4()), reason="Go live", startDate="2026-09-23", plans=selected)
        with patch.object(self.db, "_open", wraps=self.db._open) as opened:
            result = self.setup.activate(head, data, INSTANT)
        self.assertEqual((result["activated"], result["generated"]), (6, 0))
        self.assertEqual(result["items"][-1]["status"], "failed")
        # Six writes plus a bounded number of claim, snapshot and conflict reads.
        self.assertLessEqual(opened.call_count, 12)
        replay = self.setup.activate(head, data, INSTANT)
        self.assertEqual((replay["alreadyApplied"], replay["generated"]), (6, 0))
        self.assertEqual(replay["items"][-1]["status"], "failed")
        self.assertEqual(self.setup.build(INSTANT)["summary"]["issued"], 0)
        self.assertEqual(release_week(self.db, head, 1405, 7, 1, INSTANT), 6)
        self.assertEqual(self.setup.build(INSTANT)["summary"]["issued"], 6)

