"""Issued PM routing correction in disposable PostgreSQL databases."""
from copy import deepcopy
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
import unittest
from unittest.mock import patch

from pak_maintenance.common import ApiError, User, loads
from pak_maintenance.master_data import MasterDataService
from pak_maintenance.pm_responsibility import effective_owner
from pak_maintenance import pm_form_info as info
import test_pm_service as fixtures
import test_pm_governance as governance
from test_pm_service import ROOT, INSTANT
from pm_test_issue import release_week


class PmResponsibilityTests(unittest.TestCase):
    tearDown = fixtures.PmTests.tearDown
    custom = fixtures.PmTests.custom
    activate = fixtures.PmTests.activate
    order_id = fixtures.PmTests.order_id

    def setUp(self):
        fixtures.PmTests.setUp(self)
        self.users["manager"] = User("manager", role="manager")
        with self.db.transaction() as c:
            c.execute("INSERT INTO users(id,code,name,role,specialty,active,password_hash,session_epoch) "
                      "VALUES('manager','manager','مدیر','manager','',1,'',0)")
        self.plan = self.activate()
        self.assertEqual(release_week(self.db, self.users["head"], 1405, 7, 1, INSTANT), 1)
        self.id = self.order_id()

    def transfer(self, actor="head", **changes):
        payload = dict(version=1, supervisorId="sm2", reason="اصلاح ارجاع مسئول برگه")
        payload.update(changes)
        return self.pm.transfer_responsibility(self.users[actor], self.id, payload)

    def assert_error(self, status, operation):
        with self.assertRaises(ApiError) as caught:
            operation()
        self.assertEqual(caught.exception.status, status)

    def test_transfer_moves_inbox_and_permissions_preserves_identity_clears_assignee(self):
        assigned = self.pm.assign(self.users["sm"], self.id, dict(version=1, assigneeId="m1"))
        with self.db.connect() as c:
            original = c.one("SELECT * FROM pm_weekly_occurrences WHERE order_id=:id", dict(id=self.id))
            original_body = loads(c.scalar("SELECT body FROM orders WHERE id=:id", dict(id=self.id)))
        preview = self.pm.responsibility(self.users["head"], self.id)
        self.assertTrue(preview["eligible"])
        result = self.transfer(version=assigned["version"])
        self.assertIsNone(result["assigneeId"])
        self.assertEqual((result["pmSupervisorId"], result["pmOriginalSupervisorId"], result["pmEffectiveSupervisorId"]), ("sm", "sm", "sm2"))
        self.assertEqual(result["pmWindow"], original_body["pmWindow"])
        self.assertEqual(self.pm.tasks(self.users["sm"])["total"], 0)
        self.assertEqual(self.pm.tasks(self.users["sm2"])["total"], 1)
        self.assertEqual(self.work.list_page(self.users["sm"])["total"], 0)
        self.assertEqual(self.work.list_page(self.users["sm2"])["total"], 1)
        self.assert_error(403, lambda: self.work.get(self.users["sm"], self.id))
        self.assert_error(403, lambda: self.work.get(self.users["m1"], self.id))
        self.assert_error(403, lambda: self.pm.assign(self.users["sm"], self.id, dict(version=result["version"], assigneeId="m2")))
        reassigned = self.pm.assign(self.users["sm2"], self.id, dict(version=result["version"], assigneeId="m2"))
        self.assertEqual(reassigned["assigneeId"], "m2")
        with self.db.connect() as c:
            self.assertEqual(c.one("SELECT * FROM pm_weekly_occurrences WHERE order_id=:id", dict(id=self.id)), original)
            self.assertEqual(c.scalar("SELECT supervisor_id FROM pm_weekly_plans WHERE id=:id", dict(id=self.plan["id"])), "sm")
            self.assertEqual(c.scalar("SELECT COUNT(*) FROM pm_responsibility_transfers"), 1)
            self.assertEqual(c.scalar("SELECT COUNT(*) FROM audit WHERE action='transfer-weekly-pm-responsibility'"), 1)

    def test_roles_live_actor_target_specialty_active_and_reason_validation(self):
        for actor in ("admin", "sm", "m1"):
            self.assert_error(403, lambda actor=actor: self.transfer(actor))
            self.assert_error(403, lambda actor=actor: self.pm.responsibility(self.users[actor], self.id))
        for target in ("m1", "missing"):
            self.assert_error(400, lambda target=target: self.transfer(supervisorId=target))
        self.assert_error(400, lambda: self.transfer(reason=" "))
        self.assert_error(400, lambda: self.transfer(version=True))
        with self.db.transaction() as c:
            c.execute("UPDATE users SET active=0 WHERE id='sm2'")
        self.assert_error(400, lambda: self.transfer())
        with self.db.transaction() as c:
            c.execute("UPDATE users SET active=1 WHERE id='sm2'")
            c.execute("UPDATE users SET session_epoch=1 WHERE id='head'")
        self.assert_error(401, lambda: self.transfer())
        result = self.transfer("manager")
        self.assertEqual(result["pmEffectiveSupervisorId"], "sm2")

    def test_stale_duplicate_chained_transfer_and_atomic_rollback(self):
        self.assert_error(409, lambda: self.transfer(version=99))
        self.assert_error(409, lambda: self.transfer(supervisorId="sm"))
        with patch("pak_maintenance.pm_responsibility.audit", side_effect=RuntimeError("synthetic audit failure")):
            with self.assertRaises(RuntimeError):
                self.transfer()
        with self.db.connect() as c:
            self.assertEqual(c.scalar("SELECT COUNT(*) FROM pm_responsibility_transfers"), 0)
            self.assertEqual(c.scalar("SELECT version FROM orders WHERE id=:id", dict(id=self.id)), 1)
            self.assertEqual(effective_owner(c, self.id), "sm")
        moved = self.transfer()
        self.assert_error(409, lambda: self.transfer())
        returned = self.transfer(version=moved["version"], supervisorId="sm")
        self.assertEqual(returned["pmEffectiveSupervisorId"], "sm")
        history = self.pm.responsibility(self.users["head"], self.id)["history"]
        self.assertEqual([(h["fromSupervisorId"], h["toSupervisorId"]) for h in history], [("sm2", "sm"), ("sm", "sm2")])

    def test_concurrent_transfers_commit_once(self):
        def move(_):
            try:
                return self.transfer()["version"]
            except ApiError as error:
                return error.status
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sorted(pool.map(move, range(2))), [2, 409])
        with self.db.connect() as c:
            self.assertEqual(c.scalar("SELECT COUNT(*) FROM pm_responsibility_transfers"), 1)
            self.assertEqual(c.scalar("SELECT COUNT(*) FROM audit WHERE action='transfer-weekly-pm-responsibility'"), 1)

    def execution(self, transferred=False):
        version = self.transfer()["version"] if transferred else 1
        owner = "sm2" if transferred else "sm"
        assigned = self.pm.assign(self.users[owner], self.id, dict(version=version, assigneeId="m1"))
        body = deepcopy(assigned)
        body.update(description="بازدید انجام شد", workDate="2026-09-26", startTime="08:00", endTime="09:00",
                    participants=[dict(personId="m1", minutes=60)], parts=[], checklist=[],
                    pmResults={cell["id"]: "سالم" for cell in info.cells(assigned["pmSheet"]) if cell.get("editable")})
        return self.work.save(self.users["m1"], body, self.id)

    def account_change(self, identifier, **changes):
        body = dict(code=identifier, name=identifier, role="supervisor", specialty="مکانیک",
                    active=True, version=0)
        body.update(changes)
        return MasterDataService(self.db).save_user(self.users["admin"], body, identifier)

    def test_substitute_approval_revokes_access_and_preserves_execution(self):
        saved = self.execution(transferred=True)
        submitted = self.work.submit(self.users["m1"], self.id, saved["version"])
        version = submitted["version"]
        head, previous, substitute = self.users["head"], self.users["sm2"], self.users["sm"]
        approval = dict(version=version, decision="approve", grades=[dict(personId="m1", coefficient=2)])
        delegation = dict(version=version, supervisorId="sm", approvalOnly=True)
        self.assert_error(409, lambda: self.transfer(**delegation))
        with self.db.transaction() as c:
            c.execute("INSERT INTO sessions(id,user_id,epoch,expires) VALUES('session','sm2',0,'2099-01-01')")
            archive = c.one("SELECT * FROM pm_submission_archive")
            occurrence = c.one("SELECT * FROM pm_weekly_occurrences")
            work = c.one("SELECT assignee_id,body,workflow_revision FROM orders")
        self.account_change("sm2", active=False)
        with self.db.connect() as c:
            self.assertEqual(c.scalar("SELECT COUNT(*) FROM sessions"), 0)
        self.assert_error(401, lambda: self.work.decision(previous, self.id, approval))
        self.assert_error(403, lambda: self.work.get(substitute, self.id))
        self.assert_error(403, lambda: self.transfer("manager", **delegation))
        self.assert_error(403, lambda: self.pm.tasks(self.users["manager"], view="needs-reviewer"))
        self.assert_error(409, lambda: self.transfer(version=version, supervisorId="sm"))
        for target in ("m1", "sm2", "se", "missing"):
            self.assert_error(400, lambda: self.transfer(**dict(delegation, supervisorId=target)))
        page = self.pm.tasks(head, view="needs-reviewer")
        self.assertEqual(page["total"], 1)
        self.assertTrue(page["items"][0]["pmCanDelegateApproval"])
        self.assertFalse(page["items"][0]["pmCanTransferResponsibility"])
        self.assertTrue(self.pm.responsibility(head, self.id)["approvalOnly"])
        with patch("pak_maintenance.pm_responsibility.audit", side_effect=RuntimeError("synthetic audit failure")):
            with self.assertRaises(RuntimeError):
                self.transfer(**delegation)
        self.assertEqual(self.work.get(head, self.id)["version"], version)
        self.assertEqual(self.work.inbox_page(substitute)["total"], 0)
        updated = self.transfer(**delegation)
        self.assertEqual(updated["pmEffectiveSupervisorId"], "sm2")
        self.assertEqual(updated["pmApprovalReviewerId"], "sm")
        self.assert_error(409, lambda: self.transfer(**delegation))
        self.assertEqual(self.pm.tasks(head, view="needs-reviewer")["total"], 0)
        self.assertEqual(self.pm.tasks(substitute, view="submitted")["total"], 1)
        self.assertEqual(self.work.list_page(substitute)["total"], 1)
        self.assertEqual(self.work.inbox_page(substitute)["counts"]["pm"], 1)
        self.assertEqual(self.work.inbox_page(previous)["total"], 0)
        self.assert_error(403, lambda: self.work.get(self.users["se"], self.id))
        view = self.work.get(substitute, self.id)
        self.assertTrue(view["canDecide"])
        self.assertFalse(view["canReviewCorrect"])
        approval["version"] = updated["version"]
        self.assert_error(403, lambda: self.work.review_correct(substitute, self.id, dict(
            version=updated["version"], reason="اصلاح زمان گزارش", startTime="07:00")))
        def approve(_):
            try:
                return self.work.decision(substitute, self.id, approval)["status"]
            except ApiError as error:
                return error.status
        with ThreadPoolExecutor(max_workers=2) as pool:
            outcomes = list(pool.map(approve, range(2)))
        self.assertEqual(outcomes.count("head"), 1)
        self.assertTrue(any(status in (403, 409) for status in outcomes))
        self.assertEqual(self.work.inbox_page(substitute)["total"], 0)
        self.assert_error(403, lambda: self.work.get(substitute, self.id))
        with self.db.connect() as c:
            self.assertEqual(c.one("SELECT * FROM pm_submission_archive"), archive)
            self.assertEqual(c.one("SELECT * FROM pm_weekly_occurrences"), occurrence)
            self.assertEqual(c.one("SELECT assignee_id,body,workflow_revision FROM orders"), work)
            self.assertEqual(c.scalar("SELECT COUNT(*) FROM pm_responsibility_transfers"), 1)
            self.assertEqual(c.scalar("SELECT actor_id FROM approvals"), substitute.id)
            self.assertEqual(c.scalar("SELECT actor_id FROM participant_scores"), substitute.id)
            event = c.one("SELECT actor_id,details FROM audit WHERE action='delegate-weekly-pm-approval'")
            self.assertEqual((event["actor_id"], loads(event["details"])["toSupervisorId"]), ("head", "sm"))

    def test_substitution_expires_on_account_change_and_restored_owner_takes_priority(self):
        saved = self.execution()
        submitted = self.work.submit(self.users["m1"], self.id, saved["version"])
        self.account_change("sm", specialty="برق")
        delegated = self.transfer(version=submitted["version"], approvalOnly=True)
        self.assertTrue(self.work.get(self.users["sm2"], self.id)["canDecide"])
        self.account_change("sm2", active=False)
        self.assert_error(403, lambda: self.work.get(self.users["sm2"], self.id))
        self.account_change("sm2", active=True, version=1)
        self.assertEqual(self.pm.tasks(self.users["head"], view="needs-reviewer")["total"], 1)
        self.transfer(version=delegated["version"], approvalOnly=True)
        self.account_change("sm", version=1)
        self.assertEqual(self.work.inbox_page(self.users["sm2"])["total"], 0)
        self.assertEqual(self.work.inbox_page(self.users["sm"])["total"], 1)

    def test_started_submitted_returned_completed_rejected_and_archive_freezes_both_owners(self):
        saved = self.execution(True)
        self.assertFalse(self.pm.responsibility(self.users["head"], self.id)["eligible"])
        self.assert_error(409, lambda: self.transfer(version=saved["version"], supervisorId="sm"))
        submitted = self.work.submit(self.users["m1"], self.id, saved["version"])
        self.assertFalse(self.work.get(self.users["head"], self.id)["pmCanTransferResponsibility"])
        self.assert_error(403, lambda: self.work.decision(self.users["sm"], self.id, dict(version=submitted["version"], decision="return", reason="بررسی مجدد")))
        self.assertEqual(self.work.inbox_page(self.users["sm2"])["total"], 1)
        self.assertEqual(self.work.inbox_page(self.users["sm"])["total"], 0)
        self.assert_error(400, lambda: self.work.decision(self.users["sm2"], self.id, dict(version=submitted["version"], decision="return", reason="اصلاح گزارش")))
        from historical_workflow_fixtures import seed_historical_return
        returned = seed_historical_return(self.db, self.work, self.users["sm2"], submitted, 'اصلاح گزارش در نسخهٔ قدیمی')
        self.assert_error(409, lambda: self.transfer(version=returned["version"], supervisorId="sm"))
        again = self.work.submit(self.users["m1"], self.id, returned["version"])
        head = self.work.decision(self.users["sm2"], self.id, dict(version=again["version"], decision="approve", grades=[dict(personId="m1", coefficient=Decimal("2"))]))
        done = self.work.decision(self.users["head"], self.id, dict(version=head["version"], decision="approve", participantScores=[dict(personId="m1", coefficient=Decimal("3"))]))
        self.assert_error(409, lambda: self.transfer(version=done["version"], supervisorId="sm"))
        with self.db.connect() as c:
            entries = c.query("SELECT supervisor_id,body FROM pm_submission_archive WHERE order_id=:id ORDER BY workflow_revision", dict(id=self.id))
            self.assertEqual(len(entries), 2)
            for entry in entries:
                frozen = loads(entry["body"])["responsibility"]
                self.assertEqual((entry["supervisor_id"], frozen["originalSupervisorId"], frozen["effectiveSupervisorId"]), ("sm", "sm", "sm2"))
                self.assertEqual(len(frozen["transferIds"]), 1)

    def test_nonempty_results_without_participant_are_rejected_and_sql_guards_are_immutable(self):
        from psycopg.errors import CheckViolation

        with self.db.transaction() as c:
            body = loads(c.scalar("SELECT body FROM orders WHERE id=:id", dict(id=self.id)))
            body["pmResults"] = {"synthetic": "ثبت نتیجه"}
            from pak_maintenance.common import dumps
            c.execute("UPDATE orders SET body=:body WHERE id=:id", dict(id=self.id, body=dumps(body)))
        self.assert_error(409, lambda: self.transfer())
        with self.assertRaises(CheckViolation):
            with self.db.transaction() as c:
                c.execute("INSERT INTO pm_responsibility_transfers VALUES('x',:id,1,'sm','sm2','head','علت آزمایشی','2026-11-02')", dict(id=self.id))
        with self.db.transaction() as c:
            body["pmResults"] = {}
            c.execute("UPDATE orders SET body=:body WHERE id=:id", dict(id=self.id, body=dumps(body)))
        self.transfer()
        for sql in ("UPDATE pm_responsibility_transfers SET reason='tamper'", "DELETE FROM pm_responsibility_transfers", "UPDATE pm_weekly_occurrences SET supervisor_id='sm2'"):
            with self.subTest(sql=sql), self.assertRaises(CheckViolation):
                with self.db.transaction() as c:
                    c.execute(sql)

    def test_database_rejects_unauthorized_actor_target_owner_and_version(self):
        from psycopg.errors import CheckViolation

        sql = ("INSERT INTO pm_responsibility_transfers(id,order_id,order_version,from_supervisor_id,"
               "to_supervisor_id,actor_id,reason,created_at) VALUES('forged',:id,:version,:previous,:target,:actor,'علت آزمایشی','2026-11-02')")
        for changes in (dict(actor='admin'), dict(actor='sm'), dict(target='missing'), dict(target='m1'),
                        dict(previous='sm2'), dict(version=2)):
            with self.subTest(changes=changes), self.assertRaises(CheckViolation):
                with self.db.transaction() as c:
                    c.execute(sql, {'id': self.id, 'version': 1, 'previous': 'sm', 'target': 'sm2', 'actor': 'head', **changes})
        with self.db.transaction() as c:
            c.execute("UPDATE users SET active=0 WHERE id='sm2'")
        with self.assertRaises(CheckViolation):
            with self.db.transaction() as c:
                c.execute(sql, dict(id=self.id, version=1, previous='sm', target='sm2', actor='head'))
        with self.db.connect() as c:
            self.assertEqual(c.scalar('SELECT COUNT(*) FROM pm_responsibility_transfers'), 0)
            self.assertEqual(c.scalar('SELECT version FROM orders WHERE id=:id', dict(id=self.id)), 1)


class PmResponsibilityPostgresqlTests(unittest.TestCase):
    """Same acceptance through the real guarded PostgreSQL API boundary."""
    tearDown = governance.PmGovernanceTests.tearDown
    design = staticmethod(governance.PmGovernanceTests.design)

    def request(self, *args, **kwargs):
        # Match the framework adapter: domain denials become HTTP results.
        from pak_maintenance.api import safe_error
        try:
            return governance.PmGovernanceTests.request(self, *args, **kwargs)
        except ApiError as error:
            return safe_error(error)

    def setUp(self):
        governance.PmGovernanceTests.setUp(self)
        self.users["sm2"] = User("sm2", "sm2", "سرپرست جدید آزمایشی", "supervisor", "مکانیک")
        with self.db.transaction() as c:
            c.execute("INSERT INTO users(id,code,name,role,specialty,active,password_hash,session_epoch) "
                      "VALUES('sm2','sm2','سرپرست جدید آزمایشی','supervisor','مکانیک',1,'',0)")
        template = self.pm.create_template(self.users["head"], self.design())
        self.pm.edit_plan(self.users["head"], template["planId"], dict(version=1, reason="تأیید آزمایشی", assetId="a",
            supervisorId="sm", startDate="2026-09-23", slots=[dict(month=7, week=1)], active=True, mappingConfirmed=True), INSTANT)
        self.assertEqual(release_week(self.db, self.users["head"], 1405, 7, 1, INSTANT), 1)
        with self.db.connect() as c:
            self.id = c.scalar("SELECT order_id FROM pm_weekly_occurrences")

    def test_full_api_transfer_execution_approval_and_frozen_archive(self):
        path = "/api/pm/tasks/" + self.id + "/responsibility"
        self.assertEqual(self.request("GET", path, "head").payload["supervisorId"], "sm")
        moved = self.request("POST", path, "manager", dict(version=1, supervisorId="sm2", reason="اصلاح کارتابل آزمایشی")).payload
        self.assertEqual(moved["pmEffectiveSupervisorId"], "sm2")
        self.assertEqual(self.request("GET", "/api/orders/" + self.id, "sm").status, 403)
        denied = self.request("POST", "/api/pm/tasks/" + self.id + "/assign", "sm", dict(version=moved["version"], assigneeId="tech"))
        self.assertEqual(denied.status, 403)
        assigned = self.pm.assign(self.users["sm2"], self.id, dict(version=moved["version"], assigneeId="tech"))
        body = deepcopy(assigned)
        body.update(description="بازدید کامل انجام شد", workDate="2026-09-26", startTime="08:00", endTime="09:00",
            participants=[dict(personId="tech", minutes=60)], parts=[], checklist=[],
            pmResults={cell["id"]: "سالم" for cell in info.cells(assigned["pmSheet"]) if cell.get("editable")})
        work = self.services.work
        saved = work.save(self.users["tech"], body, self.id)
        submitted = work.submit(self.users["tech"], self.id, saved["version"])
        self.assertEqual(work.inbox_page(self.users["sm"])["total"], 0)
        self.assertEqual(work.inbox_page(self.users["sm2"])["total"], 1)
        head = work.decision(self.users["sm2"], self.id, dict(version=submitted["version"], decision="approve", grades=[dict(personId="tech", coefficient=Decimal("2"))]))
        done = work.decision(self.users["head"], self.id, dict(version=head["version"], decision="approve", participantScores=[dict(personId="tech", coefficient=Decimal("3"))]))
        self.assertEqual(done["status"], "completed")
        self.assertEqual(self.request("POST", path, "head", dict(version=done["version"], supervisorId="sm", reason="تغییر نامجاز سابقه")).status, 409)
        archive = self.services.archive
        archived_id = archive.list_page(self.users["planner"])["items"][0]["id"]
        before = archive.detail(self.users["planner"], archived_id)
        with self.db.transaction() as c:
            c.execute("UPDATE users SET name='نام فعلی تغییرکرده' WHERE id IN ('sm','sm2')")
        frozen = archive.detail(self.users["planner"], archived_id)
        self.assertEqual(frozen, before)
        responsibility = frozen["responsibility"]
        self.assertEqual((responsibility["originalSupervisorId"], responsibility["effectiveSupervisorId"]), ("sm", "sm2"))
        self.assertEqual(responsibility["effectiveSupervisorName"], "سرپرست جدید آزمایشی")
        self.assertEqual(len(responsibility["transferIds"]), 1)
        with self.db.connect() as c:
            self.assertEqual(c.scalar("SELECT supervisor_id FROM pm_weekly_occurrences WHERE order_id=:id", dict(id=self.id)), "sm")
            self.assertEqual(c.scalar("SELECT supervisor_id FROM pm_submission_archive WHERE id=:id", dict(id=archived_id)), "sm")

    def test_concurrency_one_commit_and_audit_failure_rolls_back_on_postgresql(self):
        def move(_):
            return self.request("POST", "/api/pm/tasks/" + self.id + "/responsibility", "head",
                                dict(version=1, supervisorId="sm2", reason="انتقال هم‌زمان آزمایشی")).status
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sorted(pool.map(move, range(2))), [200, 409])
        with patch("pak_maintenance.pm_responsibility.audit", side_effect=RuntimeError("synthetic audit failure")):
            with self.assertRaises(RuntimeError):
                self.pm.transfer_responsibility(self.users["head"], self.id, dict(version=2, supervisorId="sm", reason="آزمون بازگشت اتمی"))
        with self.db.connect() as c:
            self.assertEqual(c.scalar("SELECT COUNT(*) FROM pm_responsibility_transfers"), 1)
            self.assertEqual(c.scalar("SELECT version FROM orders WHERE id=:id", dict(id=self.id)), 2)
            self.assertEqual(effective_owner(c, self.id), "sm2")
            self.assertEqual(c.scalar("SELECT COUNT(*) FROM audit WHERE action='transfer-weekly-pm-responsibility'"), 1)

    def test_native_routing_guards_reject_forged_transfer_and_history_rewrites(self):
        sql = ("INSERT INTO pm_responsibility_transfers(id,order_id,order_version,from_supervisor_id,"
               "to_supervisor_id,actor_id,reason,created_at) VALUES('forged',:id,:version,:previous,:target,:actor,'علت آزمایشی','2026-11-02')")
        for changes in (dict(actor='admin'), dict(actor='sm'), dict(target='missing'), dict(target='tech'),
                        dict(previous='sm2'), dict(version=2)):
            with self.subTest(changes=changes), self.assertRaises(Exception) as rejected:
                with self.db.transaction() as c:
                    c.execute(sql, {'id': self.id, 'version': 1, 'previous': 'sm', 'target': 'sm2', 'actor': 'head', **changes})
            self.assertEqual(getattr(rejected.exception, 'sqlstate', None), '23514')
        self.pm.transfer_responsibility(self.users['head'], self.id,
            dict(version=1, supervisorId='sm2', reason='اصلاح ارجاع آزمایشی'))
        for sql in ("UPDATE pm_responsibility_transfers SET reason='tamper'", "DELETE FROM pm_responsibility_transfers",
                    "UPDATE pm_weekly_occurrences SET supervisor_id='sm2'"):
            with self.subTest(sql=sql), self.assertRaises(Exception) as rejected:
                with self.db.transaction() as c:
                    c.execute(sql)
            self.assertEqual(getattr(rejected.exception, 'sqlstate', None), '23514')
        with self.db.connect() as c:
            self.assertEqual(c.scalar('SELECT COUNT(*) FROM pm_responsibility_transfers'), 1)
            self.assertEqual(effective_owner(c, self.id), 'sm2')


if __name__ == "__main__":
    unittest.main()
