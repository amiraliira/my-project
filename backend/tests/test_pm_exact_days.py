"""PostgreSQL regressions for exact PM dates and date-specific calendar edits."""
from datetime import timedelta
import unittest
from uuid import uuid4

from pak_maintenance import pm_calendar as cal
from pak_maintenance.common import ApiError
from pak_maintenance.pm_service import dump, parse
import test_pm_service as fixtures
from pm_test_issue import release_week


ANCHOR = cal.from_persian(1405, 1, 1)


def at(day):
    return cal.utc_boundary(day) + timedelta(hours=12)


def days(interval, anchor=ANCHOR):
    return dict(mode="source-period", unit="day", interval=interval, anchorDate=anchor.isoformat(),
                meterPolicy="calendar-only")


class ExactDayTests(unittest.TestCase):
    setUp = fixtures.PmTests.setUp
    tearDown = fixtures.PmTests.tearDown
    custom = fixtures.PmTests.custom

    def save(self, template, rule, *, active=False, slots=None, instant=None):
        user = self.users["head"]
        plan_id = template["planId"]
        payload = dict(version=self.pm.plan(user, plan_id)["version"], reason="تأیید دورهٔ بازدید",
                       assetId="a1", supervisorId="sm", startDate=ANCHOR.isoformat(),
                       slots=slots or [], recurrence=rule, active=active, mappingConfirmed=True)
        return self.pm.edit_plan(user, plan_id, payload, instant or at(ANCHOR))

    def occurrences(self, plan_id):
        with self.db.connect() as c:
            return c.query("""SELECT w.order_id,w.plan_version,w.start_utc,w.end_utc,w.week,
                                     o.work_date,o.due_date,o.body
                              FROM pm_weekly_occurrences w JOIN orders o ON w.order_id=o.id
                              WHERE w.plan_id=:plan ORDER BY w.start_utc""", dict(plan=plan_id))

    def test_midweek_setup_exposes_actual_visit_dates_before_activation(self):
        saturday = self.save(self.custom(),dict(mode="annual-slots"),slots=[dict(month=1,week=1)])
        sunday = self.save(self.custom(period="۱۵ روزه"),days(15,ANCHOR+timedelta(days=1)))
        state = self.setup.build(at(ANCHOR+timedelta(days=2)))
        self.assertEqual(state["summary"]["readyDueThisWeek"],2)
        self.assertEqual({i["planId"]:i["openVisitStarts"] for i in state["items"]},
                         {saturday["id"]:["2026-03-21"],sunday["id"]:["2026-03-22"]})
        self.assertEqual(self.setup.build(at(ANCHOR + timedelta(days=8)))["summary"]["readyDueThisWeek"],0)

    def test_exact_days_setup_registry_due_windows_and_replay(self):
        head = self.users["head"]
        plans = {}
        for interval, label in ((15, "۱۵ روزه"), (45, "۴۵ روزه")):
            sheet = self.custom(period=label)
            detail = self.pm.plan(head, sheet["planId"])
            # A new design suggests company weeks. Explicit legacy dates remain exact.
            self.assertEqual(detail["sourcePeriodSuggestion"], dict(unit="week", interval=interval // 15 * 2))
            plans[interval] = self.save(sheet, days(interval))
        end = ANCHOR + timedelta(days=45)
        instant = at(end)
        summary = self.setup.build(instant)["summary"]
        self.assertEqual((summary["needsReview"], summary["ready"], summary["readyDueThisWeek"]), (0, 2, 2))
        request = dict(requestKey=str(uuid4()), reason="آغاز دوره‌های روزانه", startDate=ANCHOR.isoformat(),
                       plans=[dict(id=p["id"], version=p["version"]) for p in plans.values()])
        first = self.setup.activate(head, request, instant)
        self.assertEqual((first["activated"], first["generated"]), (2, 0), first)
        replay = self.setup.activate(head, request, instant)
        self.assertEqual((replay["alreadyApplied"], replay["generated"]), (2, 0))
        self.assertEqual(self.setup.build(instant)["summary"]["issued"], 0)
        for month, week, count in [(1, 1, 2), (1, 3, 1), (1, 4, 1), (2, 3, 2)]:
            self.assertEqual(release_week(self.db, head, 1405, month, week, instant), count)
        self.assertEqual(self.setup.build(instant)["summary"]["issued"], 6)
        for interval, plan in plans.items():
            rows = self.occurrences(plan["id"])
            expected = [ANCHOR + timedelta(days=n) for n in range(0, 46, interval)]
            self.assertEqual([r["work_date"] for r in rows], [d.isoformat() for d in expected])
            if interval == 15:
                # Farvardin has three starts, including its 31st day.
                self.assertEqual([r["week"] for r in rows[:3]], [1, 3, 4])
            for value, row in zip(expected, rows):
                self.assertEqual(cal.parse_utc(row["start_utc"]), cal.utc_boundary(value))
                self.assertEqual(cal.parse_utc(row["end_utc"]), cal.utc_boundary(value + timedelta(days=7)))
                self.assertEqual(row["due_date"], (value + timedelta(days=6)).isoformat())
                self.assertEqual(parse(row["body"])["pmWindow"]["startDate"], value.isoformat())
            view = self.registry.forms(head, period_class=f"days-{interval}", year=1405)
            self.assertEqual(view["total"], 1)
            self.assertEqual(view["items"][0]["planId"], plan["id"])
            self.assertEqual([s["startDate"] for s in view["items"][0]["slots"] if s["startDate"] <= end.isoformat()],
                             [d.isoformat() for d in expected])

    def test_group_start_filters_past_dates_without_reanchoring_across_new_year(self):
        head = self.users["head"]
        anchor = cal.from_persian(1408, 12, 16)
        start = anchor + timedelta(days=2)
        due = anchor + timedelta(days=15)
        self.assertEqual(cal.to_persian(due), (1409, 1, 1))
        plan = self.save(self.custom(period="پانزده روزه"), days(15, anchor))
        request = dict(requestKey=str(uuid4()), reason="شروع از تاریخ انتخابی", startDate=start.isoformat(),
                       plans=[dict(id=plan["id"], version=plan["version"])])
        result = self.setup.activate(head, request, cal.utc_boundary(due) - timedelta(seconds=1))
        self.assertEqual((result["activated"], result["generated"]), (1, 0), result)
        self.assertEqual(self.pm.generate(cal.utc_boundary(due)), 1)
        self.assertEqual(self.pm.generate(at(due)), 0)
        self.assertEqual([r["work_date"] for r in self.occurrences(plan["id"])], [due.isoformat()])
        self.assertEqual(self.pm.plan(head, plan["id"])["recurrence"]["anchorDate"], anchor.isoformat())

    def test_mixed_meter_form_allows_manual_weeks_only_with_explicit_calendar_policy(self):
        sheet = self.custom(period="۴۵ روزه")
        with self.db.transaction() as c:
            original = dict(sheet, origin="original", calendarEligible=False,
                            originalPeriodDeclarations=[dict(text="۴۰۰ ساعت / ۴۵ روزه")])
            c.execute("UPDATE pm_templates SET body=:body WHERE id=:id",
                      dict(body=dump(original), id=sheet["id"]))
        manual = dict(mode="annual-slots")
        slots = [dict(month=1, week=2), dict(month=1, week=4)]
        self.save(sheet, manual, slots=slots)
        self.assertEqual(self.setup.build(at(ANCHOR))["summary"]["needsReview"], 1)
        with self.assertRaises(ApiError):
            self.save(sheet, manual, slots=slots, active=True)
        confirmed = dict(manual, meterPolicy="calendar-only")
        plan = self.save(sheet, confirmed, slots=slots)
        self.assertEqual(self.setup.build(at(ANCHOR))["summary"]["needsReview"], 0)
        request = dict(requestKey=str(uuid4()), reason="تأیید هفته‌های انتخابی", startDate=ANCHOR.isoformat(),
                       plans=[dict(id=plan["id"], version=plan["version"])])
        result = self.setup.activate(self.users["head"], request, at(cal.from_persian(1405, 1, 31)))
        self.assertEqual((result["activated"], result["generated"]), (1, 0), result)
        self.assertFalse(self.occurrences(plan["id"]))
        for week in (2, 4):
            self.assertEqual(release_week(self.db, self.users["head"], 1405, 1, week,
                                          at(cal.from_persian(1405, 1, 31))), 1)
        self.assertEqual([r["week"] for r in self.occurrences(plan["id"])], [2, 4])

    def test_company_periods_have_one_group_and_issue_the_calendar_preview_once(self):
        head = self.users["head"]
        expected = {}
        for label, interval in (("۱۵ روزه",2),("دو هفته",2),("۴۵ روزه",6),("هفت ماهه",28),("نه ماهه",36)):
            template = self.custom(period=label)
            initial = self.pm.plan(head, template["planId"])
            self.assertEqual(initial["intervalWeeks"], interval)
            rule = dict(mode="source-period", anchorYear=1405, anchorMonth=1, week=1,
                        **initial["sourcePeriodSuggestion"])
            plan = self.save(template, rule, active=True)
            expected[plan["id"]] = [cal.get_week(1405, i//4+1, i%4+1).start_date.isoformat()
                                    for i in range(0, 48, interval)]
        view = self.registry.forms(head, year=1405)
        counts = {f["value"]:f["count"] for f in view["facets"]["periodClasses"]}
        self.assertEqual(counts, {"biweekly":2,"six-weekly":1,"seven-monthly":1,"nine-monthly":1})
        for key in ("biweekly","days-15","weeks-2"):
            self.assertEqual(self.registry.forms(head, period_class=key,year=1405)["total"], 2)
        for item in view["items"]:
            self.assertEqual([s["startDate"] for s in item["dueSlots"]], expected[item["planId"]])
            self.assertFalse(any(s["issued"] for s in item["dueSlots"]))
        end = at(cal.get_week(1405,12,4).start_date)
        self.assertEqual(self.pm.generate(end), sum(len(values) for values in expected.values()))
        self.assertEqual(self.pm.generate(end), 0)
        for item in self.registry.forms(head, year=1405)["items"]:
            self.assertTrue(all(s["issued"] for s in item["dueSlots"]))
            self.assertEqual([r["work_date"] for r in self.occurrences(item["planId"])],
                             [s["startDate"] for s in item["dueSlots"]])
            self.assertEqual([s["startDate"] for s in item["dueSlots"]], expected[item["planId"]])

    def test_calendar_respects_first_date_and_keeps_issued_history_after_rule_change(self):
        head = self.users["head"]
        sheet = self.custom(period="پانزده روزه")
        initial = days(15, ANCHOR + timedelta(days=1))
        self.save(sheet, initial, active=True)
        revised_at = at(ANCHOR + timedelta(days=8))
        self.assertEqual(self.pm.generate(revised_at), 1)
        self.save(sheet, dict(mode="source-period",unit="week",interval=2,
                              anchorYear=1405,anchorMonth=1,week=2), active=True, instant=revised_at)
        form = self.registry.forms(head, year=1405)["items"][0]
        self.assertEqual(form["slots"][:2], [dict(month=1,week=2),dict(month=1,week=4)])
        self.assertEqual(form["dueSlots"][:2], [
            dict(month=1,week=1,startDate=initial["anchorDate"],issued=True),
            dict(month=1,week=4,startDate=cal.get_week(1405,1,4).start_date.isoformat(),issued=False)])
        asset = self.registry.get(head,year=1405,period_class="biweekly")["items"][0]
        self.assertEqual(asset["forms"][0]["dueSlots"], form["dueSlots"])
        self.assertEqual(self.pm.generate(at(cal.get_week(1405,1,4).start_date)), 1)
        self.assertEqual([r["work_date"] for r in self.occurrences(form["planId"])],
                         [s["startDate"] for s in form["dueSlots"][:2]])

    def test_shift_one_week_leaves_next_year_on_its_original_cadence(self):
        sheet = self.custom(period="سالانه")
        rule = dict(mode="source-period", unit="month", interval=12, anchorYear=1405, anchorMonth=1,
                    week=1, meterPolicy="calendar-only",
                    overrides=[dict(year=1405, month=1, week=1, selected=False),
                               dict(year=1405, month=1, week=3, selected=True)])
        plan = self.save(sheet, rule, active=True)
        self.assertEqual(self.pm.plan(self.users["head"], plan["id"])["recurrence"], rule)
        self.assertEqual(self.pm.generate(at(cal.get_week(1405, 1, 1).start_date)), 0)
        self.assertEqual(self.pm.generate(at(cal.get_week(1406, 1, 1).start_date)), 2)
        self.assertEqual([r["week"] for r in self.occurrences(plan["id"])], [3, 1])
        for year, week in ((1405, 3), (1406, 1)):
            view = self.registry.forms(self.users["head"], year=year)
            self.assertEqual(view["items"][0]["slots"], [dict(month=1, week=week)])

    def test_backlog_and_slot_collision_do_not_rewrite_or_skip_issued_work(self):
        sheet = self.custom(period="۱۵ روزه")
        plan = self.save(sheet, days(15), active=True)
        instant = at(ANCHOR + timedelta(days=1))
        with self.assertRaises(ApiError) as pending:
            self.save(sheet, days(45), active=True, instant=instant)
        self.assertEqual(pending.exception.status, 409)
        self.assertEqual(self.pm.generate(instant), 1)
        original = self.occurrences(plan["id"])
        with self.assertRaises(ApiError) as conflict:
            self.save(sheet, days(15, ANCHOR + timedelta(days=4)), active=True, instant=instant)
        self.assertEqual(conflict.exception.status, 400)
        self.assertEqual(self.pm.plan(self.users["head"], plan["id"])["version"], plan["version"])
        new_start = ANCHOR + timedelta(days=10)
        revised = self.save(sheet, days(45, new_start), active=True, instant=instant)
        self.assertEqual(self.pm.generate(at(new_start)), 1)
        rows = self.occurrences(plan["id"])
        self.assertEqual(rows[:1], original)
        self.assertEqual(rows[1]["plan_version"], revised["version"])
        self.assertEqual(rows[1]["work_date"], new_start.isoformat())

    def test_overrides_on_day_manual_and_ten_month_plans_reach_the_correct_week(self):
        changes = [dict(year=1405,month=1,week=1,selected=False), dict(year=1405,month=1,week=2,selected=True)]
        day = self.save(self.custom(period="۱۵ روزه"), dict(days(15), overrides=changes), active=True)
        manual = self.save(self.custom(), dict(mode="annual-slots",overrides=changes), active=True,
                           slots=[dict(month=1,week=1)])
        long = self.save(self.custom(period="ده‌ماهه"), dict(mode="source-period", unit="month", interval=10,
            anchorYear=1405,anchorMonth=1,week=1,overrides=changes), active=True)
        for plan in [day,manual,long]:
            self.assertEqual(self.pm.plan(self.users["head"],plan["id"])["recurrence"]["overrides"],changes)
        self.assertEqual(self.pm.generate(at(ANCHOR)),0)
        self.assertEqual(self.pm.generate(at(ANCHOR+timedelta(days=7))),3)
        self.assertEqual(self.pm.generate(at(ANCHOR+timedelta(days=7))),0)
        self.pm.generate(at(cal.get_week(1406,9,1).start_date))
        self.assertEqual([r["work_date"] for r in self.occurrences(day["id"])[:3]],
                         [(ANCHOR+timedelta(days=d)).isoformat() for d in (7,15,30)])
        self.assertEqual([r["work_date"] for r in self.occurrences(long["id"])],
                         [cal.get_week(y,m,w).start_date.isoformat() for y,m,w in [(1405,1,2),(1405,11,1),(1406,9,1)]])
        self.assertEqual([r["week"] for r in self.occurrences(manual["id"])],[2,1])

    def test_group_start_respects_later_individual_start_and_manual_one_off(self):
        head = self.users["head"]
        sheet = self.custom(period="هر ۳ هفته")
        self.assertEqual(self.pm.plan(head,sheet["planId"])["sourcePeriodSuggestion"],dict(unit="week",interval=3))
        first = cal.get_week(1405,1,2).start_date
        rule = dict(mode="annual-slots",overrides=[dict(year=1405,month=1,week=w,selected=True) for w in (1,2)])
        plan = self.pm.edit_plan(head,sheet["planId"],dict(version=1,reason="بازدید اختصاصی",assetId="a1",
            supervisorId="sm",startDate=first.isoformat(),slots=[],recurrence=rule,active=False,mappingConfirmed=True),at(ANCHOR))
        summary = self.setup.build(at(ANCHOR))["summary"]
        self.assertEqual((summary["ready"],summary["readyDueThisWeek"]),(1,0))
        result = self.setup.activate(head,dict(requestKey=str(uuid4()),reason="شروع گروهی",startDate=ANCHOR.isoformat(),
            plans=[dict(id=plan["id"],version=plan["version"])]),at(ANCHOR))
        self.assertEqual((result["activated"],result["generated"]),(1,0),result)
        self.assertEqual(self.pm.plan(head,plan["id"])["startDate"],first.isoformat())
        self.assertEqual(self.pm.generate(at(first)),1)
        self.assertEqual(self.pm.generate(at(cal.get_week(1406,1,3).start_date)),0)

    def test_six_original_day_forms_without_calendar_can_be_confirmed_and_issued(self):
        # A reproducible selection from the optional baseline, not a production snapshot.
        seed = fixtures.ROOT / ".build" / "acceptance-inputs-current" / "seed"
        if not (seed / "pm-import.json").is_file():
            self.skipTest("Originals are supplied separately from public source")
        head = self.users["head"]
        self.pm.stage_import(head, seed)
        pending = self.setup.build(at(ANCHOR))
        samples = []
        for n in (15, 45):
            eligible = [r for r in pending["items"] if not r["slots"] and r["periodInfo"]["intervalDays"]==n]
            self.assertEqual(len(eligible), 3 if n == 15 else 9)
            # Include mixed hour/day and grouped forms. Use disposable synthetic
            # asset rows so the check can isolate scheduling from equipment policy.
            eligible.sort(key=lambda r: (not r["periodInfo"]["meterHours"], r["planId"]))
            for index, row in enumerate(eligible[:3]):
                plan = self.pm.plan(head, row["planId"])
                self.assertEqual(plan["sourcePeriodSuggestion"], dict(unit="week",interval=n // 15 * 2))
                with self.db.transaction() as c:
                    for code in plan.get("memberCodes", []):
                        c.execute("INSERT INTO assets(id,code,name,hall,line,body) "
                                  "VALUES(:id,:code,'test',:hall,'','{}') ON CONFLICT(code) DO NOTHING",
                                  dict(id=str(uuid4()),code=code,hall=row["hall"]))
                manual = index == 0
                plan = self.pm.edit_plan(head,row["planId"],dict(
                    version=row["version"],reason="انتخاب دورهٔ روزانه یا هفته‌های مشخص",
                    assetId=None if plan["groupedSheet"] else "a1",supervisorId="sm",
                    startDate=ANCHOR.isoformat(),slots=[dict(month=1,week=1)] if manual else [],
                    recurrence=dict(mode="annual-slots",meterPolicy="calendar-only") if manual else days(n),
                    active=False,mappingConfirmed=True),at(ANCHOR))
                samples.append(dict(id=plan["id"],version=plan["version"]))
        after = self.setup.build(at(ANCHOR))
        self.assertEqual(after["summary"]["needsReview"], pending["summary"]["needsReview"]-6)
        self.assertEqual(after["summary"]["ready"], pending["summary"]["ready"]+6)
        self.assertEqual(after["summary"]["issued"],0)
        result = self.setup.activate(head,dict(requestKey=str(uuid4()),reason="تأیید شروع برنامه",
            startDate=ANCHOR.isoformat(),plans=samples),at(ANCHOR))
        self.assertEqual((result["activated"],result["generated"]),(6,0),result)
        self.assertEqual(release_week(self.db, head, 1405, 1, 1, at(ANCHOR)), 6)
        self.assertEqual(release_week(self.db, head, 1405, 1, 1, at(ANCHOR)), 0)
        self.assertEqual(self.setup.build(at(ANCHOR))["summary"]["active"],6)
