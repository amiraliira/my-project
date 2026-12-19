"""Preserve historical work targets and isolate defective legacy PM plans on PostgreSQL."""
from datetime import date, timedelta
import unittest

from pak_maintenance.common import ApiError, dumps, loads, today
from pak_maintenance.master_data import MasterDataService
from pak_maintenance.work_service import WorkService
import test_workflow as workflow


class LegacyPlanDocumentTests(unittest.TestCase):
    def test_bad_checklist_is_not_published_as_a_work_order(self):
        for checklist in ("corrupt", [3], [{"text": []}], [{"text": "Test", "done": "false"}]):
            with self.subTest(checklist=checklist):
                plan = dict(interval_days=15, next_due="2026-01-01",
                            body=dumps(dict(assigneeId="m1", title="Inspect pump", checklist=checklist)))
                body, issue = WorkService.read_legacy_plan(plan)
                self.assertEqual(issue, "invalid-plan-body")
                self.assertEqual(body, {})


class HistoricalWorkTests(unittest.TestCase):
    body = workflow.WorkflowCase.body
    submitted = workflow.WorkflowCase.submitted

    def setUp(self):
        workflow.set_up_postgresql_workflow(self)
        self.master = MasterDataService(self.db)
        self.head = self.users["head"]

    def denied(self, status, callback):
        with self.assertRaises(ApiError) as rejected:
            callback()
        self.assertEqual(rejected.exception.status, status)

    def correct(self, row, actor="sm", **changes):
        request = dict(version=row["version"], reason="Verify minutes",
                       participants=[dict(personId="m1", minutes=55)],
                       grades=[dict(personId="m1", coefficient=1), dict(personId="m2", coefficient=2)])
        request.update(changes)
        return self.work.review_correct(self.users[actor], row["id"], request)

    def test_existing_report_keeps_its_archived_target_and_historical_location(self):
        row = self.submitted()
        with self.db.transaction() as c:
            c.execute("UPDATE assets SET hall='New hall',line='New line' WHERE id='asset'")
        self.master.set_asset_status(self.head, dict(version=1, active=False), "asset")
        self.denied(400, lambda: self.work.save(self.users["m1"], self.body()))
        self.denied(403, lambda: self.correct(row, "se"))
        self.denied(400, lambda: self.correct(row, assetId="different"))
        corrected = self.correct(row)
        self.assertEqual((corrected["assetId"], corrected["hall"], corrected["line"]),
                         ("asset", row["hall"], row["line"]))
        self.assertEqual({p["personId"]: p["minutes"] for p in corrected["participants"]},
                         {"m1": 55, "m2": 60, "e1": 60})
        self.assertEqual(corrected["workflowRevision"], row["workflowRevision"] + 1)
        self.denied(409, lambda: self.correct(row))
        with self.db.transaction(write=False) as c:
            self.assertEqual(c.scalar("SELECT active FROM assets WHERE id='asset'"), 0)
            self.assertEqual(c.scalar("SELECT count(*) FROM audit WHERE action='review-correction'"), 1)
            self.assertEqual(c.scalar("SELECT quantity_units FROM order_parts"), 1000001)

    def test_inconsistent_saved_target_never_silently_changes_during_review(self):
        row = self.submitted()
        with self.db.transaction() as c:
            c.execute("INSERT INTO assets(id,code,name,hall,line,body) VALUES('other','A02','Other','H','L','{}')")
            body = loads(c.scalar("SELECT body FROM orders"))
            body["assetId"] = "other"
            c.execute("UPDATE orders SET body=:body", {"body": dumps(body)})
        self.denied(409, lambda: self.correct(row))
        with self.db.transaction(write=False) as c:
            self.assertEqual(c.scalar("SELECT version FROM orders"), row["version"])
            self.assertEqual(c.scalar("SELECT count(*) FROM approvals"), 0)

    @staticmethod
    def plan(due):
        return dict(assetId="asset", assigneeId="m1", title="Inspection", intervalDays=30,
                    nextDueDate=due, active=True, checklist=[dict(text="Check bearing")])

    def test_invalid_calendar_dates_are_rejected_on_creation_and_edit(self):
        for invalid in ("1999-12-31", "2025-02-29", "9999-01-01"):
            with self.subTest(due=invalid):
                self.denied(400, lambda: self.master.save_plan(self.head, self.plan(invalid)))
        row = self.master.save_plan(self.head, self.plan("2000-01-01"))
        edited = dict(row, nextDueDate="1999-12-31")
        self.denied(400, lambda: self.master.save_plan(self.head, edited, row["id"]))
        with self.db.transaction(write=False) as c:
            self.assertEqual(c.scalar("SELECT next_due FROM plans"), "2000-01-01")

    def test_bad_first_page_cannot_starve_valid_work_or_flood_the_audit(self):
        due = today()
        valid = self.master.save_plan(self.head, self.plan(due))
        old = dumps(self.plan("1999-12-31"))
        with self.db.transaction() as c:
            c.execute("INSERT INTO plans(id,asset_id,interval_days,next_due,version,active,body) "
                      "SELECT 'old-'||i,'asset',30,'1999-12-31',1,1,:body FROM generate_series(1,200) AS i",
                      {"body": old})
            c.execute("INSERT INTO plans(id,asset_id,interval_days,next_due,version,active,body) "
                      "VALUES ('bad-interval','asset',4000,:due,1,1,:body), "
                      "('invalid-json','asset',30,:due,1,1,'{')", {"due": due, "body": dumps(self.plan(due))})
        self.assertEqual(self.work.generate_pm(), 1)
        self.assertEqual(self.work.generate_pm(), 0)
        with self.db.transaction(write=False) as c:
            self.assertEqual(c.query("SELECT plan_id,due_date FROM pm_occurrences"),
                             [dict(plan_id=valid["id"], due_date=due)])
            self.assertEqual(c.scalar("SELECT next_due FROM plans WHERE id=:id", valid),
                             (date.fromisoformat(due) + timedelta(days=30)).isoformat())
            self.assertEqual(c.scalar("SELECT count(*) FROM plans WHERE version=1 AND active=1"), 202)
            self.assertEqual(c.scalar("SELECT body FROM plans WHERE id='old-1'"), old)
            warnings = c.query("SELECT entity_id,details FROM audit WHERE action='legacy-pm-invalid'")
            self.assertEqual(len(warnings), 202)
            self.assertEqual(len({r["entity_id"] for r in warnings}), 202)
            self.assertTrue(all(loads(r["details"])["reason"] for r in warnings))

    def test_legacy_invalid_date_can_be_deactivated_or_repaired_but_not_reactivated(self):
        old = dict(self.plan("1999-12-31"), id="old", version=1)
        with self.db.transaction() as c:
            c.execute("INSERT INTO plans(id,asset_id,interval_days,next_due,version,active,body) "
                      "VALUES('old','asset',30,'1999-12-31',1,1,:body)", {"body": dumps(old)})
        stopped = self.master.save_plan(self.head, dict(old, active=False), "old")
        self.denied(400, lambda: self.master.save_plan(self.head, dict(stopped, active=True), "old"))
        self.master.save_plan(self.head, dict(stopped, active=True, nextDueDate=today()), "old")
        self.assertEqual(self.work.generate_pm(), 1)
        self.assertEqual(self.work.generate_pm(), 0)

    def test_bad_legacy_document_stays_visible_to_head_and_does_not_break_scoped_reads(self):
        mechanical = self.master.save_plan(self.head, self.plan(today()))
        electric = self.master.save_plan(self.head, dict(self.plan(today()), assigneeId="e1"))
        with self.db.transaction() as c:
            c.execute("INSERT INTO plans(id,asset_id,interval_days,next_due,version,active,body) "
                      "VALUES('corrupt','asset',30,'2001-01-01',1,1,'{')")
        all_plans = self.master.plans(self.head)
        self.assertEqual(len(all_plans), 3)
        self.assertTrue(next(p for p in all_plans if p["id"] == "corrupt")["issue"])
        self.assertEqual([p["id"] for p in self.master.plans(self.users["sm"])], [mechanical["id"]])
        self.assertEqual(self.work.generate_pm(self.users["sm"]), 1)
        with self.db.transaction(write=False) as c:
            self.assertEqual(c.scalar("SELECT plan_id FROM pm_occurrences"), mechanical["id"])
            self.assertEqual(c.scalar("SELECT version FROM plans WHERE id=:id", electric), 1)

