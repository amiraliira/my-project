"""Long-interval plan edits after manual weekly issue on disposable PostgreSQL."""
import unittest

from pak_maintenance import pm_calendar as cal
from pak_maintenance.common import ApiError
from pm_test_issue import release_week
import test_pm_governance as fixtures


class LongIntervalEditTests(unittest.TestCase):
    setUp = fixtures.PmGovernanceTests.setUp
    tearDown = fixtures.PmGovernanceTests.tearDown
    design = staticmethod(fixtures.PmGovernanceTests.design)

    def issue_first_visit(self):
        head = self.users["head"]
        plan_id = self.pm.create_template(head, self.design(period="۳۶ ماهه"))["planId"]
        first = cal.get_week(1403, 1, 1)
        instant = first.utc_window()[0]
        rule = dict(mode="source-period", unit="month", interval=36,
                    anchorYear=1403, anchorMonth=1, week=1)
        values = dict(version=1, reason="ثبت برنامه سه ساله", assetId="a", supervisorId="sm",
                      startDate=first.start_date.isoformat(), slots=[], recurrence=rule,
                      active=True, mappingConfirmed=True)
        plan = self.pm.edit_plan(head, plan_id, values, instant)
        self.assertEqual(release_week(self.db, head, 1403, 1, 1, instant), 1)
        with self.db.connect() as c:
            self.assertEqual(c.scalar("SELECT cursor_month FROM pm_weekly_plans WHERE id=:id",
                                      dict(id=plan_id)), 140302)
        edit = dict(values, version=plan["version"], reason="تغییر دوره بازدید به چهار سال",
                    recurrence=dict(rule, interval=48))
        return head, plan_id, edit

    def test_edit_after_more_than_two_years_without_a_due_visit(self):
        head, plan_id, edit = self.issue_first_visit()
        instant = cal.get_week(1405, 3, 1).utc_window()[0]
        with self.db.connect() as c:
            self.pm.require_drained(c, instant, plan_id=plan_id)
        self.pm.edit_plan(head, plan_id, edit, instant)
        saved = self.pm.plan(head, plan_id)
        self.assertEqual((saved["version"], saved["recurrence"]["interval"]), (3, 48))

    def test_edit_cannot_skip_next_due_visit_after_three_years(self):
        head, plan_id, edit = self.issue_first_visit()
        instant = cal.get_week(1406, 1, 1).utc_window()[0]
        with self.assertRaises(ApiError) as error:
            self.pm.edit_plan(head, plan_id, edit, instant)
        self.assertEqual(error.exception.status, 409)
        self.assertEqual(self.pm.plan(head, plan_id)["version"], edit["version"])
        self.assertEqual(release_week(self.db, head, 1406, 1, 1, instant), 1)
        self.assertEqual(self.pm.edit_plan(head, plan_id, edit, instant)["version"], 3)
