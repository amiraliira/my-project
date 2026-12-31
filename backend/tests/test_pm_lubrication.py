"""Execution-only result cells on immutable, imported lubrication sheets."""
from copy import deepcopy
import hashlib
import unittest

from pak_maintenance import pm_form_info as info
from pak_maintenance.common import ApiError, dumps, loads
import test_pm_governance as fixtures
from test_pm_service import INSTANT
from pm_test_issue import release_week


def original_sheet():
    def row(identifier, task, name, code, *, header=False):
        labels = (task, name, code)
        return dict(id=identifier, cells=[
            dict(id=f"{identifier}-{i}", text=text, editable=False, activity=i == 0 and not header)
            for i, text in enumerate(labels)
        ])

    return dict(id="service-sheet", formKind="lubrication", title="سرویس و روانکاری",
                period="ماهانه", hall="فرایند", specialty="mechanical", assetMemberCodes=["A-1"],
                bodyBlocks=[dict(id="block", type="table", tableId="original")],
                tables=[dict(id="original", rows=[
                    row("heading", "شرح کار", "نام دستگاه", "کد دستگاه", header=True),
                    row("task1", "روانکاری", "پمپ", "A-1"),
                    row("task2", "روانکاری", "پمپ", "A-1"),
                    row("empty", " ", "", ""),
                ])])


def result_keys(sheet):
    return [cell["id"] for cell in info.cells(sheet) if cell.get("editable")]


class LubricationProjectionTests(unittest.TestCase):
    def test_only_real_tasks_have_results_and_source_does_not_change(self):
        source = original_sheet()
        original = deepcopy(source)
        view = info.execution_sheet(source)
        self.assertEqual(source, original)
        self.assertEqual(view["tables"][:-1], original["tables"])
        self.assertEqual(view["bodyBlocks"][-1]["tableId"], view["tables"][-1]["id"])
        self.assertEqual(len(set(result_keys(view))), 2)
        self.assertIn("A-1", view["tables"][-1]["rows"][1]["cells"][0]["text"])
        self.assertEqual(result_keys(view), result_keys(info.execution_sheet(original)))
        self.assertIs(info.execution_sheet(view), view)
        source.pop("bodyBlocks")
        self.assertNotIn("bodyBlocks", info.execution_sheet(source))

    def test_native_results_other_forms_and_empty_sheets_are_untouched(self):
        original = original_sheet()
        for kind in ("control", "inspection", "grouped-inspection"):
            sheet = dict(original, formKind=kind)
            self.assertIs(info.execution_sheet(sheet), sheet)
        without_tasks = dict(original, tables=[])
        self.assertIs(info.execution_sheet(without_tasks), without_tasks)
        original["tables"][0]["rows"][1]["cells"][2]["editable"] = True
        self.assertIs(info.execution_sheet(original), original)


class LubricationPostgresTests(unittest.TestCase):
    setUp = fixtures.PmGovernanceTests.setUp
    tearDown = fixtures.PmGovernanceTests.tearDown

    def test_required_answers_persist_and_archive_against_the_issued_revision(self):
        seed = self.directory / "seed"
        originals = seed / "pm-originals"
        originals.mkdir()
        content = b"synthetic lubrication source"
        digest = hashlib.sha256(content).hexdigest()
        (originals / (digest + ".docx")).write_bytes(content)
        template = dict(original_sheet(), source=dict(sha256=digest, path="test.docx"))
        (seed / "pm-import.json").write_text(dumps({"templates": [template]}), encoding="utf-8")
        self.pm.stage_import(self.users["head"], seed)
        self.pm.edit_plan(self.users["head"], "plan-service-sheet",
                          dict(version=1, reason="تأیید برگه", assetId="a", supervisorId="sm",
                               startDate="2026-09-23", slots=[dict(month=7, week=1)],
                               active=True, mappingConfirmed=True), INSTANT)
        self.assertEqual(release_week(self.db, self.users["head"], 1405, 7, 1, INSTANT), 1)
        with self.db.transaction(write=False) as c:
            order_id = c.scalar("SELECT order_id FROM pm_weekly_occurrences")
        assigned = self.pm.assign(self.users["sm"], order_id, dict(version=1, assigneeId="tech"))
        first, second = result_keys(assigned["pmSheet"])
        technician = self.users["tech"]
        work = self.services.work
        body = dict(assigned, description="روانکاری پمپ انجام شد", workDate="2026-09-26",
                    startTime="08:00", endTime="09:00", participants=[dict(personId="tech", minutes=60)],
                    parts=[], checklist=[])
        with self.assertRaises(ApiError):
            work.save(technician, dict(body, pmResults={"task1-0": "غیرمجاز"}), order_id)
        partial = work.save(technician, dict(body, pmResults={first: "سالم", second: "  "}), order_id)
        with self.assertRaises(ApiError):
            work.submit(technician, order_id, partial["version"])
        answers = {first: "سالم", second: "انجام شد"}
        saved = work.save(technician, dict(partial, pmResults=answers), order_id)
        submitted = work.submit(technician, order_id, saved["version"])
        self.assertEqual(submitted["status"], "supervisor")
        self.pm.edit_template(self.users["head"], template["id"], dict(
            version=1, reason="فعالیت جدید", changes=[dict(cellId="task1-0", text="تعویض روغن")]))
        archive = self.services.archive
        planner = self.users["planner"]
        entry = archive.list_page(planner)["items"][0]
        detail = archive.detail(planner, entry["id"])
        self.assertEqual(detail["results"], answers)
        self.assertEqual(detail["sheet"], assigned["pmSheet"])
        with self.db.transaction(write=False) as c:
            original = loads(c.scalar("SELECT body FROM pm_template_revisions WHERE revision=1"))
        self.assertEqual(original["tables"], template["tables"])
        self.assertEqual(original["bodyBlocks"], template["bodyBlocks"])
