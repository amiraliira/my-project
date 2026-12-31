"""Head release to supervisor PM inbox, using the same scope as /api/pm/tasks."""
from datetime import timedelta
from types import SimpleNamespace
import unittest
from unittest.mock import Mock

from pak_maintenance.application import Scheduler
from pak_maintenance import pm_calendar as cal
import test_pm_service as fixtures
from pm_test_issue import release_week


class SchedulerTests(unittest.TestCase):
    def test_worker_wakes_at_tehran_midnight_or_immediately_if_a_scan_crosses_it(self):
        boundary = cal.get_week(1405, 7, 3).utc_window()[0]
        start = boundary - timedelta(seconds=13)
        self.assertEqual(Scheduler._next_delay(start, start + timedelta(seconds=2)), 11)
        self.assertEqual(Scheduler._next_delay(start, boundary + timedelta(seconds=2)), 0)
        self.assertEqual(Scheduler._next_delay(boundary, boundary), 60)

    def test_scheduler_never_issues_weekly_pm_even_when_enabled(self):
        services = SimpleNamespace(pm=Mock(), work=Mock())
        services.work.generate_pm.return_value = 3
        worker = Scheduler(services)
        services.pm.has_due.return_value = True
        self.assertEqual(worker.tick(fixtures.INSTANT), 3)
        services.pm.has_due.assert_not_called()
        services.pm.generate.assert_not_called()
        services.work.generate_pm.assert_called_once_with()
        worker.stop()
        self.assertEqual(worker.tick(fixtures.INSTANT), 0)
        services.pm.generate.assert_not_called()
        services.work.generate_pm.assert_called_once_with()


class ScheduledInboxPostgresqlTests(unittest.TestCase):
    setUp = fixtures.PmTests.setUp
    tearDown = fixtures.PmTests.tearDown
    custom = fixtures.PmTests.custom

    def worker(self, enabled=True):
        return Scheduler(SimpleNamespace(pm=self.pm, work=self.work), enabled)

    def schedule(self, title, *, recurrence=None, slots=None, owner="sm", active=True):
        template = self.custom(title=title)
        start = cal.from_persian(1405, 7, 1)
        return self.pm.edit_plan(self.users["head"], template["planId"], dict(
            version=1, reason="تأیید تقویم بازدید", assetId="a1", supervisorId=owner,
            startDate=start.isoformat(), slots=slots or [], recurrence=recurrence,
            active=active, mappingConfirmed=True), cal.utc_boundary(start))

    def pending(self, user, instant, page=1):
        return self.pm.tasks(self.users[user], view="pending", page=page, size=25, instant=instant)

    def test_saturday_head_release_delivers_more_than_one_page_to_the_selected_supervisor(self):
        visit = cal.get_week(1405, 7, 3)
        start, deadline = visit.utc_window()
        self.assertEqual(visit.start_date.weekday(), 5)
        before = start - timedelta(microseconds=1)
        slots = [dict(month=7, week=3)]
        plans = {self.schedule(f"بازدید تجهیز {n}", slots=slots)["id"] for n in range(26)}
        self.schedule("آماده ولی غیرفعال", slots=slots, active=False)
        worker = self.worker()
        self.assertEqual(worker.tick(before), 0)
        self.assertEqual(release_week(self.db, self.users["head"], 1405, 7, 3, before), 0)
        self.assertEqual(self.pending("sm", before)["total"], 0)
        self.assertEqual(self.worker(False).tick(start), 0)
        self.assertEqual(self.pending("sm", start)["total"], 0)
        self.assertEqual(worker.tick(start), 0)
        self.assertEqual(self.pending("sm", start)["total"], 0)
        self.assertEqual(release_week(self.db, self.users["head"], 1405, 7, 3, start), len(plans))
        first = self.pending("sm", start)
        self.assertEqual((first["total"], first["counts"]["pending"], first["totalPages"]), (26, 26, 2))
        items = first["items"] + self.pending("sm", start, page=2)["items"]
        self.assertEqual({row["pmWeeklyPlanId"] for row in items}, plans)
        self.assertEqual(len({row["id"] for row in items}), 26)
        for item in items:
            self.assertEqual(item["pmEffectiveSupervisorId"], "sm")
            self.assertEqual(item["pmExecutionState"], "unassigned")
            self.assertFalse(item["pmOverdue"])
            self.assertEqual(item["pmWindow"]["startDate"], visit.start_date.isoformat())
            self.assertEqual(item["dueDate"], visit.end_date.isoformat())
        for other in ("sm2", "se", "m1"):
            self.assertEqual(self.pending(other, start)["total"], 0)
        self.assertEqual(worker.tick(start), 0)
        self.assertEqual(release_week(self.db, self.users["head"], 1405, 7, 3, start), 0)
        late = self.pending("sm", deadline)
        self.assertEqual(late["counts"]["unassignedOverdue"], 26)
        self.assertTrue(all(item["pmOverdue"] and item["pmOverdueDays"] == 1 for item in late["items"]))

    def test_moved_ten_month_visit_waits_for_head_after_restart_and_reaches_correct_owner_once(self):
        rule = dict(mode="source-period", unit="month", interval=10, anchorYear=1405,
                    anchorMonth=7, week=1, meterPolicy="calendar-only", overrides=[
                        dict(year=1406, month=5, week=1, selected=False),
                        dict(year=1406, month=5, week=3, selected=True)])
        self.schedule("بازدید ده‌ماهه", recurrence=rule, owner="se")
        initial = cal.get_week(1405, 7, 1)
        original = cal.get_week(1406, 5, 1)
        moved = cal.get_week(1406, 5, 3)
        following = cal.get_week(1407, 3, 1)
        worker = self.worker()
        head = self.users["head"]
        self.assertEqual(worker.tick(initial.utc_window()[0]), 0)
        self.assertEqual(release_week(self.db, head, 1405, 7, 1, initial.utc_window()[0]), 1)
        self.assertEqual(worker.tick(original.utc_window()[0]), 0)
        self.assertEqual(release_week(self.db, head, 1406, 5, 1, original.utc_window()[0]), 0)
        self.assertEqual(worker.tick(moved.utc_window()[0] - timedelta(microseconds=1)), 0)
        worker.stop()
        resumed = self.worker()
        monday = moved.utc_window()[0] + timedelta(days=2)
        self.assertEqual(resumed.tick(monday), 0)
        self.assertEqual(release_week(self.db, head, 1406, 5, 3, monday), 1)
        self.assertEqual(release_week(self.db, head, 1406, 5, 3, monday), 0)
        self.assertEqual(self.pending("sm", monday)["total"], 0)
        inbox = self.pending("se", monday)
        self.assertEqual([item["workDate"] for item in inbox["items"]],
                         [initial.start_date.isoformat(), moved.start_date.isoformat()])
        self.assertEqual(inbox["counts"]["overdue"], 1)
        self.assertEqual(resumed.tick(following.utc_window()[0]), 0)
        self.assertEqual(release_week(self.db, head, 1407, 3, 1, following.utc_window()[0]), 1)
        self.assertEqual(self.pending("se", following.utc_window()[0])["total"], 3)

    def test_exact_day_visit_is_not_issued_early_on_saturday(self):
        saturday = cal.get_week(1405, 7, 3).start_date
        monday = saturday + timedelta(days=2)
        rule = dict(mode="source-period", unit="day", interval=15, anchorDate=monday.isoformat(),
                    meterPolicy="calendar-only")
        self.schedule("بازدید پانزده روزه", recurrence=rule)
        worker = self.worker()
        self.assertEqual(worker.tick(cal.utc_boundary(saturday)), 0)
        for i in range(3):
            date = monday + timedelta(days=15 * i)
            start = cal.utc_boundary(date)
            self.assertEqual(worker.tick(start - timedelta(microseconds=1)), 0)
            self.assertEqual(worker.tick(start), 0)
            y, m, d = cal.to_persian(date)
            slot = min(4, (d - 1) // 7 + 1)
            self.assertEqual(release_week(self.db, self.users["head"], y, m, slot,
                                          start - timedelta(microseconds=1)), 0)
            self.assertEqual(release_week(self.db, self.users["head"], y, m, slot, start), 1)
            self.assertEqual(self.pending("sm", start)["items"][-1]["workDate"], date.isoformat())

    def test_current_filter_excludes_overdue_rows_and_preserves_supervisor_scope(self):
        self.schedule("بازدید متوالی", slots=[dict(month=7, week=1), dict(month=7, week=2)])
        worker = self.worker()
        start, deadline = cal.get_week(1405, 7, 1).utc_window()
        self.assertEqual(worker.tick(start), 0)
        self.assertEqual(release_week(self.db, self.users["head"], 1405, 7, 1, start), 1)
        supervisor = self.users["sm"]
        first = self.pm.tasks(supervisor, view="current", instant=deadline - timedelta(microseconds=1))
        self.assertEqual((first["total"], first["counts"]["current"]), (1, 1))
        self.assertEqual(self.pm.tasks(supervisor, view="current", instant=deadline)["total"], 0)
        self.assertEqual(worker.tick(deadline), 0)
        self.assertEqual(release_week(self.db, self.users["head"], 1405, 7, 2, deadline), 1)
        current = self.pm.tasks(supervisor, view="current", instant=deadline)
        self.assertEqual(current["counts"]["pending"], 2)
        self.assertEqual(current["counts"]["overdue"], 1)
        self.assertEqual((current["total"], current["counts"]["current"]), (1, 1))
        self.assertNotEqual(current["items"][0]["id"], first["items"][0]["id"])
        self.assertFalse(current["items"][0]["pmOverdue"])
        self.assertEqual(self.pending("sm", deadline)["total"], 2)
        self.assertEqual(self.pm.tasks(self.users["sm2"], view="current", instant=deadline)["total"], 0)
        self.assertEqual(self.pm.tasks(supervisor, view="current", overdue=True, instant=deadline)["items"], [])
