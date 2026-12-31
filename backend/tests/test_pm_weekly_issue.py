"""PostgreSQL checks for review, snapshot integrity, isolation and replay."""
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
import unittest

from pak_maintenance import pm_calendar as cal
from pak_maintenance.common import ApiError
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
