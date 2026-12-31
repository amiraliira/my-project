"""PostgreSQL checks for review, snapshot integrity, isolation and replay."""
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from time import perf_counter
import unittest
from unittest.mock import patch

from pak_maintenance import pm_calendar as cal
from pak_maintenance.common import ApiError, dumps, loads
from pak_maintenance.database import Connection
from pak_maintenance.pm_weekly_issue import WeeklyIssueService
import test_pm_governance as fixtures


class WeeklyIssueTests(unittest.TestCase):
    setUp = fixtures.PmGovernanceTests.setUp
    tearDown = fixtures.PmGovernanceTests.tearDown
    request = fixtures.PmGovernanceTests.request
    design = staticmethod(fixtures.PmGovernanceTests.design)
    assert_status = fixtures.PmGovernanceTests.assert_status

    def prepare(self, count=2):
        self.s = WeeklyIssueService(self.db)
        self.head = self.users["head"]
        self.w = cal.get_week(1405, 10, 1)
        self.date = self.w.start_date.isoformat()
        self.now = self.w.utc_window()[0]
        self.assertEqual(self.date, "2026-12-26")
        for i in range(count):
            t = self.pm.create_template(self.head, self.design(title="پمپ " + str(i)))
            self.pm.edit_plan(self.head, t["planId"], dict(
                version=1, reason="ثبت برنامه هفتگی", assetId="a", supervisorId="sm",
                startDate=cal.from_persian(1405,9,14).isoformat(),
                slots=[dict(month=m, week=k) for m in (9,10) for k in range(1,5)],
                active=True, mappingConfirmed=True), self.now)
        self.page = self.s.review(self.head, instant=self.now)
        self.payload = dict(date=self.date, items=[
            dict(planId=item["planId"], token=item["token"]) for item in self.page["items"]])

    def send(self):
        return self.s.issue(self.head, self.payload, self.now)

    def test_backdated_issue_keeps_revision_title_through_preview_order_and_history(self):
        self.prepare(1)
        first = self.page["items"][0]
        # A later publication changes the library label, never the older visit.
        with self.db.transaction() as c:
            body = loads(c.scalar("SELECT body FROM pm_templates WHERE id=:id", dict(id=first["templateId"])))
            body.update(title="عنوان تازه", version=2)
            args = dict(id=first["templateId"], title=body["title"], body=dumps(body),
                        stamp=cal.utc_text(self.now + timedelta(days=1)))
            c.execute("UPDATE pm_templates SET title=:title,version=2,body=:body WHERE id=:id", args)
            c.execute("INSERT INTO pm_template_revisions(template_id,revision,body,reason,actor_id,created_at) "
                      "VALUES(:id,2,:body,'اصلاح عنوان','head',:stamp)", args)
        self.now += timedelta(days=8)
        review = self.s.review(self.head, self.date, self.now)["items"][0]
        self.assertEqual((review["title"], review["templateVersion"]), (first["title"], 1))
        preview = self.s.preview(self.head, first["planId"], self.date, review["token"], self.now)
        self.assertEqual((preview["title"], preview["version"]), (first["title"], 1))
        self.payload["items"][0]["supervisorId"] = "se"
        self.assertEqual(self.send()["generated"], 1)
        history = self.s.review(self.head, self.date, self.now)["items"][0]
        self.assertEqual((history["title"], history["templateVersion"], history["supervisorId"]),
                         (first["title"], 1, "se"))
        with self.db.connect() as c:
            order = loads(c.scalar("SELECT body FROM orders"))
            self.assertEqual((order["title"], order["pmSheet"]["version"]), (first["title"], 1))
        next_visit = self.s.review(self.head, instant=self.now)["items"][0]
        self.assertEqual((next_visit["title"], next_visit["templateVersion"], next_visit["supervisorId"]),
                         ("عنوان تازه", 2, "sm"))

    def test_batch_statement_count_and_atomicity(self):
        self.prepare(1)
        # Clone one synthetic weekly plan in this disposable database only.
        with self.db.transaction() as c:
            c.execute("""INSERT INTO pm_weekly_plans
                SELECT 'plan-' || n,template_id,asset_id,supervisor_id,specialty,hall,version,active,
                       mapping_confirmed,start_date,cursor_month,next_scan,
                       jsonb_set(body::jsonb,'{id}',to_jsonb('plan-' || n))::text
                FROM pm_weekly_plans CROSS JOIN generate_series(1,499) n""")
            c.execute("""INSERT INTO pm_plan_revisions
                SELECT id,version,body,'برنامهٔ آزمایشی','head',:stamp FROM pm_weekly_plans
                WHERE id<>:source""", dict(stamp=cal.utc_text(self.now), source=self.page["items"][0]["planId"]))
        statement = Connection._statement
        calls = []

        def count(connection, sql, params):
            calls.append(sql)
            return statement(connection, sql, params)

        counts = []
        for week, size in enumerate((40, 500), 1):
            window = cal.get_week(1405, 10, week)
            self.now = window.utc_window()[0]
            page = self.s.review(self.head, instant=self.now)
            self.payload = dict(date=page["startDate"], items=[
                dict(planId=item["planId"], token=item["token"]) for item in page["items"][:size]])
            calls.clear()
            start = perf_counter()
            with patch.object(Connection, "_statement", count):
                self.assertEqual(self.send(), dict(generated=size, alreadyIssued=0))
            counts.append(len(calls))
            print(f"PM issue {size} visits, {len(calls)} statements incl. transaction, "
                  f"{(perf_counter()-start)*1000:.1f} ms", flush=True)
            self.assertEqual(self.send(), dict(generated=0, alreadyIssued=size))
        with self.db.connect() as c:
            self.assertEqual(c.scalar("SELECT COUNT(*) FROM orders"), 540)
            self.assertEqual(c.scalar("SELECT COUNT(*) FROM pm_weekly_assets"), 540)
            self.assertEqual(c.scalar("SELECT COUNT(*) FROM pm_weekly_occurrences"), 540)
            self.assertEqual(c.scalar("SELECT COUNT(DISTINCT entity_id) FROM audit WHERE action='issue-weekly-pm'"), 540)
            self.assertEqual(c.scalar("SELECT COUNT(*) FROM audit WHERE action='issue-weekly-pm'"), 540)
            self.assertEqual(c.scalar("SELECT COUNT(*) FROM pm_weekly_plans WHERE cursor_month=140509"), 500)
        self.assertEqual(counts[0], counts[1])
        self.assertLessEqual(counts[1], 18)

    def test_saturday_read_only_selection_single_owner_history_and_repeat(self):
        self.prepare()
        self.assertEqual(self.s.review(self.head, instant=self.now-timedelta(seconds=1))["week"],4)
        self.assertEqual(self.s.summary(self.head,self.now)["current"]["ready"],2)
        self.assertEqual(self.page["previousDate"], "2026-12-19")
        self.assertEqual(self.page["nextDate"], "2027-01-02")
        self.assertEqual(self.s.review(self.head,"2026-12-23",self.now)["month"],9)
        self.assertEqual(self.s.review(self.head,"2026-12-23",self.now)["week"],4)
        first = self.page["items"][0]
        preview = self.s.preview(self.head, first["planId"], self.date, first["token"], self.now)
        self.assertEqual(preview["title"],first["title"])
        self.assertEqual(preview["version"],first["templateVersion"])
        with self.db.connect() as c:
            self.assertEqual(c.scalar("SELECT COUNT(*) FROM orders"),0)
        self.payload["items"] = [dict(self.payload["items"][0],supervisorId="se")]
        self.assertEqual(self.send(),dict(generated=1,alreadyIssued=0))
        self.assertEqual(self.send(),dict(generated=0,alreadyIssued=1))
        stats=self.s.summary(self.head,self.now)
        self.assertEqual((stats["current"]["ready"],stats["current"]["issued"],stats["previous"]["ready"]),(1,1,2))
        self.assertEqual(self.pm.tasks(self.users["se"],view="pending",instant=self.now)["total"],1)
        self.assertEqual(self.pm.tasks(self.users["sm"],view="pending",instant=self.now)["total"],0)
        self.assertEqual(self.pm.plan(self.head,first["planId"])["supervisorId"],"sm")
        with self.db.connect() as c:
            self.assertEqual(c.scalar("SELECT COUNT(*) FROM pm_weekly_occurrences"),1)
            self.assertEqual(c.scalar("SELECT COUNT(*) FROM audit WHERE actor_id='head' AND action='issue-weekly-pm'"),1)
        self.assertEqual(self.s.review(self.head,self.date,self.now)["items"][-1]["supervisorId"],"se")

    def test_denies_future_invalid_owner_stale_and_other_roles(self):
        self.prepare()
        for role in ["planner","admin","tech","sm","manager"]:
            self.assert_status(403,lambda:self.s.issue(self.users[role],self.payload,self.now))
            self.assert_status(403,lambda:self.s.review(self.users[role]))
        self.assert_status(409,lambda:self.s.issue(self.head,self.payload,self.now-timedelta(seconds=1)))
        self.payload["items"][1]["supervisorId"]="tech"
        self.assert_status(409,self.send)
        self.payload["items"][1].pop("supervisorId")
        self.payload["items"][1]["token"]="a"*64
        self.assert_status(409,self.send)
        self.payload["items"] *= 2
        self.assert_status(400,self.send)
        with self.db.connect() as c:
            self.assertEqual(c.scalar("SELECT COUNT(*) FROM orders"),0)

    def test_concurrent_clicks_create_one_visit_each(self):
        self.prepare(5)
        with ThreadPoolExecutor(max_workers=3) as pool:
            outcomes=list(pool.map(lambda _:self.send(),range(3)))
        self.assertEqual(sum(r["generated"] for r in outcomes),5)
        self.assertEqual(sum(r["alreadyIssued"] for r in outcomes),10)
        with self.db.connect() as c:
            self.assertEqual(c.scalar("SELECT COUNT(*) FROM orders"),5)

    def test_http_weekly_routes_head_only_and_no_bulk_issuer(self):
        self.prepare(1)
        self.assertFalse(hasattr(self.pm,"generate"))
        self.assert_status(404,lambda:self.request("POST","/api/pm/generate","head",{}))
        self.assert_status(403,lambda:self.request("GET","/api/pm/weekly-issue","sm"))
        page=self.request("GET","/api/pm/weekly-issue","head",query=dict(date=self.date)).payload
        self.assertEqual(page["month"],10)
        self.assertEqual(len(page["items"]),1)
        self.request("GET","/api/pm/weekly-issue-summary","head")
        row=page["items"][0]
        preview=self.request("GET","/api/pm/weekly-issue/"+row["planId"],"head",
                             query=dict(date=self.date,token=row["token"])).payload
        self.assertEqual(preview["id"],row["templateId"])
        self.assert_status(403,lambda:self.request("POST","/api/pm/weekly-issue","se",self.payload))
