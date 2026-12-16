"""The operator report must agree with the PM setup screen and never mutate plans."""
from contextlib import redirect_stderr, redirect_stdout
from datetime import datetime, timezone
from importlib.util import module_from_spec, spec_from_file_location
from io import StringIO
import json
from pathlib import Path
import unittest
from unittest.mock import Mock, patch

from pak_maintenance.database import Database
from pak_maintenance.pm_setup import PmSetupService
from pg_test_support import fresh_database


BACKEND = Path(__file__).absolute().parents[1]
SPEC = spec_from_file_location("pm_diagnostic", BACKEND / "tools/diagnose_pm_setup.py")
tool = module_from_spec(SPEC)
SPEC.loader.exec_module(tool)


class PmDiagnosticTests(unittest.TestCase):
    def test_control_ledger_never_recommends_a_fake_activity_or_equipment(self):
        data = tool._details({"mappingConfirmed": False, "blockedReasons": ["کنترل"]},
                             {"formKind": "control"}, {}, {})
        self.assertEqual(len(data["actions"]), 1)
        self.assertIn("فعال نکنید", data["actions"][0])

    def test_archived_member_is_distinct_from_missing_code_and_confirmed_replacement(self):
        row = dict(mappingConfirmed=True, blockedReasons=["تیم"], supervisorName=None, slots=[],
                   recurrence={"mode": "annual-slots"})
        template = dict(assetMemberCodes=["A", "B"])
        group = tool._details(row, template, {"A": False}, {})
        self.assertEqual(group["archivedCodes"], ["A"])
        self.assertEqual(group["missingCodes"], ["B"])
        single = tool._details(row, dict(assetMemberCodes=["old"]), {}, {})
        self.assertEqual(single["missingCodes"], [])

    def test_text_report_includes_issued_count(self):
        output = StringIO()
        with redirect_stdout(output):
            tool.show(dict(summary=dict(total=3, active=1, ready=1, needsReview=1, issued=17),
                           workerEnabled=True, blocked=[]))
        self.assertIn("صادرشده 17", output.getvalue())

    def test_write_and_config_secrets_are_rejected(self):
        with self.assertRaises(RuntimeError):
            tool._Snapshot(None).transaction(write=True)
        output = StringIO()
        settings = Mock()
        settings.load_config.side_effect = ValueError("private-test-value")
        with patch.dict("sys.modules", {"app.settings": settings}), patch("sys.path", []), \
                redirect_stderr(output), redirect_stdout(output):
            self.assertEqual(tool.main(["--json"]), 1)
        settings.load_config.assert_called_once()
        self.assertNotIn("private-test-value", output.getvalue())

    def test_postgresql_snapshot_matches_ui_and_day_review_does_not_change_readiness(self):
        cfg, _ = fresh_database(self, prefix="pmdiag")
        db = Database(cfg)
        instant = datetime(2026, 12, 12, tzinfo=timezone.utc)
        with db.transaction() as c:
            c.execute("INSERT INTO users(id,code,name,role,specialty,active,password_hash,session_epoch) "
                      "VALUES('s','s','Supervisor','supervisor','mechanical',1,'',0)")
            c.execute("INSERT INTO assets(id,code,name,hall,line,body) VALUES('a','05--05','A','شیر','','{}')")
            for key, codes, confirmed in (("single", ["05-05"], 0), ("group", ["05--05", "53-04"], 1),
                                          ("ready", ["05-05"], 1), ("retired", ["old"], 0)):
                template = dict(assetMemberCodes=codes, period="۱۵ روزه", hall="شیر",
                                tables=[dict(rows=[dict(cells=[dict(text="بازدید", activity=True)])])])
                c.execute("INSERT INTO pm_templates(id,title,specialty,hall,period,version,mapping_status,body) "
                          "VALUES(:id,:id,'mechanical','شیر','۱۵ روزه',1,:status,:body)",
                          dict(id=key, status="retired" if key == "retired" else "verified", body=json.dumps(template)))
                c.execute("INSERT INTO pm_weekly_plans(id,template_id,asset_id,supervisor_id,specialty,hall,"
                          "version,active,mapping_confirmed,start_date,cursor_month,next_scan,body) "
                          "VALUES(:id,:id,'a','s','mechanical','شیر',1,0,:confirmed,'2026-09-23',140507,'2026-09-23',:body)",
                          dict(id=key, confirmed=confirmed, body=json.dumps({"slots": [{"month": 7, "week": 1}]})))
        ui = PmSetupService(db, None).build(instant)
        with patch.object(db, "transaction", wraps=db.transaction) as transaction:
            report = tool.diagnose(db, False, periods=True, instant=instant)
        self.assertTrue(all(call.kwargs == {"write": False} for call in transaction.call_args_list))
        self.assertEqual(report["summary"], ui["summary"])
        self.assertEqual({x["planId"]: x["blockedReasons"] for x in report["blocked"]},
                         {x["planId"]: x["blockedReasons"] for x in ui["items"] if not x["ready"]})
        blocked = {x["planId"]: x for x in report["blocked"]}
        self.assertEqual(set(blocked), {"single", "group"})
        self.assertEqual(blocked["single"]["possibleMatches"], {"05-05": ["05--05"]})
        self.assertEqual(blocked["group"]["missingCodes"], ["53-04"])
        self.assertEqual({x["planId"] for x in report["periodReview"]}, {"single", "group", "ready"})
        self.assertNotIn("periodReview", tool.diagnose(db, False, instant=instant))
        self.assertNotIn("Supervisor", json.dumps(report))
        self.assertEqual(ui, PmSetupService(db, None).build(instant))
