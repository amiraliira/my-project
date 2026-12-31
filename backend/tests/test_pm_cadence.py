"""Regression cases for PAK's source labels and long PM intervals. No database needed."""
from datetime import timedelta
import unittest

from pak_maintenance import pm_calendar as cal, pm_schedule
from pak_maintenance.common import ApiError
from pak_maintenance.pm_service import PmService


class RecurrenceTests(unittest.TestCase):
    def test_explicit_interval_precedes_generic_label(self):
        for label, weeks in (("هفتگی", 1), ("دو هفتگی", 2), ("دو‌هفتگی", 2),
                             ("۲ هفتگی", 2), ("دوهفتگی", 2), ("شش هفتگی", 6),
                             ("۴۵ روزه (۶ هفتگی)", 6), ("دو ماهانه", 8), ("۲ سالانه", 96)):
            with self.subTest(label=label):
                self.assertEqual(pm_schedule.read_period(label).interval_weeks, weeks)
        self.assertTrue(pm_schedule.read_period("دو هفتگی / ۴۵ روزه").conflict)
        self.assertEqual(pm_schedule.read_period("۴۰۰ ساعت / دو هفتگی").meter_hours, 400)

    def test_pending_gate_handles_long_intervals_and_real_debt(self):
        start = cal.get_week(1403, 1, 1).start_date
        plan = dict(effectiveFromUtc=cal.utc_text(cal.utc_boundary(start)),
                    recurrence=dict(mode="source-period", unit="month", interval=36,
                                    anchorYear=1403, anchorMonth=1, week=1))
        row = dict(id="synthetic", start_date=start.isoformat(), cursor_month=140302,
                   body=plan, eligible_owner="test")

        class ReadOnly:
            def query(self, sql, params):
                if "FROM pm_weekly_plans" in sql:
                    return [row]
                if "FROM pm_weekly_occurrences" in sql:
                    return []
                raise AssertionError(sql)

        def at(year, month):
            instant = cal.get_week(year, month, 1).utc_window()[0] + timedelta(hours=12)
            PmService.require_drained(None, ReadOnly(), instant, plan_id="synthetic")

        for month in (1, 2, 12):
            with self.subTest(month=month):
                at(1405, month)
        with self.assertRaises(ApiError) as err:
            at(1406, 1)
        self.assertEqual(err.exception.status, 409)
        plan["recurrence"]["overrides"] = [dict(year=1405, month=2, week=1, selected=True)]
        with self.assertRaises(ApiError):
            at(1405, 2)
