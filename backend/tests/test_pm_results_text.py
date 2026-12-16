"""PM observations are text. Employee grades remain a separate workflow."""
from decimal import Decimal
import unittest

from pak_maintenance import pm_form_info as info
from pak_maintenance.common import ApiError
import test_pm_service as fixtures


class InspectionResultTests(unittest.TestCase):
    setUp = fixtures.PmTests.setUp
    tearDown = fixtures.PmTests.tearDown
    activate = fixtures.PmTests.activate
    custom = fixtures.PmTests.custom
    order_id = fixtures.PmTests.order_id

    def test_text_and_readings_are_independent_of_employee_grading(self):
        self.activate()
        self.assertEqual(self.pm.generate(fixtures.INSTANT), 1)
        order_id, technician, owner = self.order_id(), self.users["m1"], self.users["sm"]
        assigned = self.pm.assign(owner, order_id, dict(version=1, assigneeId="m1"))
        first, second = [c["id"] for c in info.cells(assigned["pmSheet"]) if c.get("editable")]
        body = dict(assigned, description="بازدید پمپ انجام شد", workDate="2026-09-26",
                    startTime="08:00", endTime="09:00", participants=[dict(personId="m1", minutes=60)],
                    parts=[], checklist=[])
        for invalid in (10, "x" * 2001):
            with self.assertRaises(ApiError):
                self.work.save(technician, dict(body, pmResults={first: invalid}), order_id)
        answers = {first: "فشار ۱۲ بار اندازه‌گیری شد.\nنشتی رفع شد.", second: "0"}
        draft = self.work.save(technician, dict(body, pmResults=answers), order_id)
        self.assertEqual(draft["pmResults"], answers)
        submitted = self.work.submit(technician, order_id, draft["version"])
        reviewed = self.work.decision(owner, order_id, dict(
            version=submitted["version"], decision="approve",
            grades=[dict(personId="m1", coefficient=Decimal("1.25"))]))
        done = self.work.decision(self.users["head"], order_id, dict(
            version=reviewed["version"], decision="approve",
            participantScores=[dict(personId="m1", coefficient=Decimal("2"))]))
        self.assertEqual(done["status"], "completed")
        self.assertEqual(done["pmResults"], answers)
        self.assertEqual(done["score"], Decimal("2.50"))
