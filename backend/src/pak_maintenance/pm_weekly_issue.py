"""Read-only planning weeks and explicit, atomic release by the technical head."""
from collections import defaultdict
from datetime import datetime, timezone
from hashlib import sha256
from uuid import uuid4

from . import pm_calendar as cal, pm_schedule
from .common import ApiError, audit, dumps
from .pm_responsibility import ELIGIBLE_PM_OWNER, owner_sql
from .pm_service import parse, require_chief, template_view, validate_date
from .security import assert_live_actor


def _adjacent(window, step):
    number = window.persian_year * 48 + (window.slot.month - 1) * 4 + window.slot.ordinal - 1
    year, slot = divmod(number + step, 48)
    return cal.get_week(year, slot // 4 + 1, slot % 4 + 1)


def _week(value):
    """The fourth planning week remains selected until the next month's first Saturday."""
    year, month, _ = cal.to_persian(value)
    if not 1300 <= year <= 1600:
        raise ApiError(400, "سال انتخابی خارج از محدودهٔ تقویم است.")
    first = cal.get_week(year, month, 1)
    return _adjacent(first, min(3, (value - first.start_date).days // 7))


def _version_key(item):
    # A concurrency marker, never a substitute for rechecking permissions or the due date.
    fields = ('planId', 'version', 'templateId', 'templateVersion', 'supervisorId',
              'supervisorName', 'startDate', 'endDate', 'title', 'specialty', 'hall')
    return sha256(dumps([item[k] for k in fields]).encode()).hexdigest()


def _plans(c, selection=None):
    params, clause = {}, ""
    if selection:
        params = {f"p{i}": value for i, value in enumerate(sorted(selection))}
        clause = " AND p.id IN (" + ",".join(":" + key for key in params) + ")"
    return c.query(
        "SELECT p.*, f.title, f.version AS form_version, u.name AS owner_name,"
        " CASE WHEN " + ELIGIBLE_PM_OWNER + " THEN 1 ELSE 0 END AS eligible"
        " FROM pm_weekly_plans p JOIN pm_templates f ON p.template_id=f.id"
        " LEFT JOIN users u ON u.id=p.supervisor_id"
        " WHERE p.active=1 AND p.mapping_confirmed=1 AND f.mapping_status<>'retired'"
        + clause + " ORDER BY p.id", params)


def _issued(c, window):
    rows = c.query(
        "SELECT w.*,o.title,p.hall,u.name AS owner_name,u.id AS actual_owner "
        "FROM pm_weekly_occurrences w JOIN orders o ON w.order_id=o.id "
        "JOIN pm_weekly_plans p ON p.id=w.plan_id LEFT JOIN users u ON u.id=" + owner_sql("w") +
        " WHERE w.persian_year=:y AND w.month=:m AND w.week=:w",
        dict(y=window.persian_year, m=window.slot.month, w=window.slot.ordinal))
    return {r['plan_id']: r for r in rows}


def _revisions(c):
    versions = defaultdict(list)
    for row in c.query("SELECT template_id,revision,created_at FROM pm_template_revisions ORDER BY revision"):
        versions[row["template_id"]].append((row["revision"], row["created_at"]))
    return versions


def _scheduled(row, plan, window):
    for visit in pm_schedule.windows_for_month(plan, window.persian_year, window.slot.month):
        if (visit.slot == window.slot and visit.start_date.isoformat() >= row["start_date"]
                and visit.utc_window()[0] >= cal.parse_utc(plan["effectiveFromUtc"])):
            return visit
    return None


def _entries(c, window, today, selected=None, *, plans=None, versions=None):
    """Use the same keys as the annual calendar, even for an old exact-day recurrence."""
    existing = _issued(c, window)
    for key, old in existing.items():
        if selected and key not in selected:
            continue
        visit = cal.WeekWindow(window.persian_year, window.slot, cal.tehran_date(cal.parse_utc(old["start_utc"])))
        item = dict(planId=key, templateId=old["template_id"], version=old["plan_version"],
                    templateVersion=old["template_version"], title=old["title"], hall=old["hall"],
                    specialty=old["specialty"], supervisorName=old["owner_name"] or "",
                    supervisorId=old["actual_owner"] or old["supervisor_id"],
                    startDate=visit.start_date.isoformat(), endDate=visit.end_date.isoformat(),
                    issued=True, canIssue=False, reason="صادر شده")
        item["token"] = _version_key(item)
        yield item, None, None, visit
    if plans is None:
        plans = _plans(c, selected)
    if versions is None:
        versions = _revisions(c)
    for row in plans:
        if row["id"] in existing:
            continue
        plan = parse(row["body"])
        visit = _scheduled(row, plan, window)
        if not visit:
            continue
        # Freeze the revision applicable at the scheduled visit, including the original
        # import fallback for forms first digitised after their scheduled start.
        minimum = plan.get("minimumTemplateVersion", 1)
        available = [(rev, stamp) for rev, stamp in versions[row["template_id"]] if rev >= minimum]
        start_utc = cal.utc_text(visit.utc_window()[0])
        revision = next((rev for rev, stamp in reversed(available) if stamp <= start_utc),
                        available[0][0] if available else 0)
        reason = ""
        if not row["eligible"]:
            reason = "مسئول را در بخش راه‌اندازی برنامه‌ها اصلاح کنید."
        elif not revision:
            reason = "نسخهٔ معتبر برگه پیدا نشد."
        elif visit.start_date > today:
            reason = "هنوز موعد صدور نرسیده است."
        item = dict(planId=row["id"], templateId=row["template_id"], version=row["version"],
                    templateVersion=revision, title=row["title"], hall=row["hall"],
                    specialty=row["specialty"], supervisorName=row["owner_name"] or "",
                    supervisorId=row["supervisor_id"] or "", startDate=visit.start_date.isoformat(),
                    endDate=visit.end_date.isoformat(), issued=False, canIssue=not reason, reason=reason)
        item["token"] = _version_key(item)
        yield item, row, plan, visit


def _revision(c, item):
    row = c.one("SELECT r.body,r.template_id AS id,r.revision AS version,t.mapping_status "
                "FROM pm_template_revisions r JOIN pm_templates t ON t.id=r.template_id "
                "WHERE r.template_id=:id AND r.revision=:v",
                dict(id=item["templateId"], v=item["templateVersion"]))
    if not row:
        raise ApiError(409, "نسخهٔ منتشرشدهٔ برگه پیدا نشد.")
    return row


def _insert(c, actor, item, row, plan, visit, owner, instant):
    template = parse(_revision(c, item)["body"])
    order = str(uuid4())
    start, end = map(cal.utc_text, visit.utc_window())
    created = cal.utc_text(instant)
    stamp = dict(year=visit.persian_year, month=visit.slot.month, week=visit.slot.ordinal,
                 startDate=item["startDate"], endDate=item["endDate"], startUtc=start, endUtc=end)
    body = dict(type="PM", assetId=row["asset_id"], title=template.get("title", ""),
                description="", workDate=item["startDate"], dueDate=item["endDate"],
                startTime="", endTime="", durationMinutes=0, assigneeId=None, participants=[],
                parts=[], checklist=[], downtimeMinutes=0, productionStopped=False,
                pmWeeklyPlanId=row["id"], pmSheet=dict(id=item["templateId"], version=item["templateVersion"],
                source=template.get("source")), pmResults={}, pmAssetCodes=plan.get("assetCodes", []),
                pmWindow=stamp, pmSpecialty=row["specialty"], pmSupervisorId=owner)
    c.execute("INSERT INTO orders(id,number,version,workflow_revision,type,status,asset_id,created_by,"
              "assignee_id,work_date,due_date,body,title,description,duration_minutes,created_at,updated_at) "
              "VALUES(:id,:number,1,1,'PM','draft',:asset,:owner,NULL,:start,:end,:body,:title,'',0,:created,:created)",
              dict(id=order, number=f"PMW-{visit.key}-{order.replace('-', '')}", asset=row["asset_id"],
                   owner=owner, start=item["startDate"], end=item["endDate"], body=dumps(body),
                   title=body["title"], created=created))
    for member in plan.get("assetIds", []):
        c.execute("INSERT INTO pm_weekly_assets(order_id,asset_id) VALUES(:order,:member)",
                  dict(order=order, member=member))
    c.execute("INSERT INTO pm_weekly_occurrences(plan_id,persian_year,month,week,order_id,plan_version,"
              "template_id,template_version,start_utc,end_utc,specialty,supervisor_id) "
              "VALUES(:id,:year,:month,:week,:order,:version,:template,:revision,:start,:end,:spec,:owner)",
              dict(id=row["id"], year=visit.persian_year, month=visit.slot.month, week=visit.slot.ordinal,
                   order=order, version=row["version"], template=row["template_id"],
                   revision=item["templateVersion"], start=start, end=end, spec=row["specialty"], owner=owner))
    audit(c, actor, "issue-weekly-pm", "order", order,
          dict(planId=row["id"], planVersion=row["version"], templateId=row["template_id"],
               templateVersion=item["templateVersion"], slot=visit.key, supervisorId=owner,
               plannedSupervisorId=row["supervisor_id"], manual=True), created_at=created)


def _track_pending(c, row, plan, today):
    """Advance the old edit guard only through fully settled months, never past a skipped visit."""
    cursor, current = row["cursor_month"], cal.month_key(today)
    if cursor > current:
        return
    issued = {(i["persian_year"], i["month"], i["week"]) for i in c.query(
        "SELECT persian_year,month,week FROM pm_weekly_occurrences WHERE plan_id=:p", dict(p=row["id"]))}
    effective = cal.parse_utc(plan["effectiveFromUtc"])
    while cursor <= current:
        year, month = divmod(cursor, 100)
        if any(w.start_date.isoformat() >= row["start_date"] and w.utc_window()[0] >= effective
               and (year, month, w.slot.ordinal) not in issued
               for w in pm_schedule.windows_for_month(plan, year, month)):
            break
        cursor = cal.next_month(cursor)
    c.execute("UPDATE pm_weekly_plans SET cursor_month=:cursor,next_scan=:scan WHERE id=:id",
              dict(cursor=cursor, scan=cal.from_persian(cursor // 100, cursor % 100, 1).isoformat(), id=row["id"]))


class WeeklyIssueService:
    def __init__(self, db):
        self.db = db

    def review(self, actor, value=None, instant=None):
        require_chief(actor)
        today = cal.tehran_date(instant or datetime.now(timezone.utc))
        chosen = validate_date(value) if value is not None else today
        window = _week(chosen)
        with self.db.transaction(write=False) as c:
            items = [entry[0] for entry in _entries(c, window, today)]
        items.sort(key=lambda i: (i["issued"], not i["canIssue"], i["specialty"], i["hall"], i["title"]))
        return dict(today=today.isoformat(), date=chosen.isoformat(), year=window.persian_year,
                    month=window.slot.month, week=window.slot.ordinal, startDate=window.start_date.isoformat(),
                    endDate=window.end_date.isoformat(), previousDate=_adjacent(window, -1).start_date.isoformat(),
                    nextDate=_adjacent(window, 1).start_date.isoformat(), items=items)

    def summary(self, actor, instant=None):
        require_chief(actor)
        today = cal.tehran_date(instant or datetime.now(timezone.utc))
        window = _week(today)
        with self.db.transaction(write=False) as c:
            plans, versions = _plans(c), _revisions(c)
            def counts(w):
                items = [e[0] for e in _entries(c, w, today, plans=plans, versions=versions)]
                return dict(startDate=w.start_date.isoformat(), week=w.slot.ordinal, month=w.slot.month,
                            ready=sum(i["canIssue"] for i in items), issued=sum(i["issued"] for i in items),
                            blocked=sum(not i["issued"] and i["startDate"] <= today.isoformat()
                                        and not i["canIssue"] for i in items))
            return dict(current=counts(window), previous=counts(_adjacent(window, -1)),
                        upcoming=counts(_adjacent(window, 1)))

    def preview(self, actor, identifier, value, token, instant=None):
        require_chief(actor)
        window = _week(validate_date(value))
        today = cal.tehran_date(instant or datetime.now(timezone.utc))
        with self.db.transaction(write=False) as c:
            for item, *_ in _entries(c, window, today, [identifier]):
                if item["token"] == token:
                    return template_view(_revision(c, item))
        raise ApiError(409, "برگه تغییر کرده است. فهرست را تازه کنید.")

    def issue(self, actor, payload, instant=None):
        require_chief(actor)
        instant = instant or datetime.now(timezone.utc)
        today = cal.tehran_date(instant)
        if not isinstance(payload, dict) or set(payload) != {"date", "items"}:
            raise ApiError(400, "تاریخ و برگه‌های انتخابی الزامی است.")
        chosen = validate_date(payload["date"])
        window = _week(chosen)
        if chosen != window.start_date:
            raise ApiError(400, "تاریخ شروع هفته را از فهرست انتخاب کنید.")
        items = payload["items"]
        if not isinstance(items, list) or not 1 <= len(items) <= 500:
            raise ApiError(400, "بین یک تا ۵۰۰ برگه انتخاب کنید.")
        selected = {}
        for item in items:
            if (not isinstance(item, dict) or set(item) - {"planId", "token", "supervisorId"}
                    or not isinstance(item.get("planId"), str) or not 1 <= len(item["planId"]) <= 100
                    or not isinstance(item.get("token"), str) or len(item["token"]) != 64
                    or item["planId"] in selected
                    or ("supervisorId" in item and (not isinstance(item["supervisorId"], str)
                                                    or not 1 <= len(item["supervisorId"]) <= 100))):
                raise ApiError(400, "انتخاب برگه نامعتبر یا تکراری است.")
            selected[item["planId"]] = item

        def release(c):
            assert_live_actor(c, actor)
            # Ordered row locks plus a SERIALIZABLE transaction cover concurrent approvals/edits.
            params = {f"p{i}": value for i, value in enumerate(sorted(selected))}
            c.query("SELECT id FROM pm_weekly_plans WHERE id IN (" +
                    ",".join(":" + k for k in params) + ") ORDER BY id FOR UPDATE", params)
            entries = list(_entries(c, window, today, selected))
            if len(entries) != len(selected):
                raise ApiError(409, "برنامه تغییر کرده است. فهرست را دوباره بررسی کنید.")
            batch = []
            for item, row, plan, visit in entries:
                choice = selected[item["planId"]]
                if item["issued"]:
                    continue
                if choice["token"] != item["token"]:
                    raise ApiError(409, "برگه یا مسئول تغییر کرده است. فهرست را تازه و دوباره بررسی کنید.")
                if not item["canIssue"]:
                    raise ApiError(409, item["reason"])
                batch.append((item, row, plan, visit, choice.get("supervisorId", item["supervisorId"])))
            for owner in sorted({b[-1] for b in batch}):
                if not c.one("SELECT u.id FROM users u WHERE u.id=:id AND " + ELIGIBLE_PM_OWNER +
                             " FOR SHARE", dict(id=owner)):
                    raise ApiError(409, "سرپرست فعال با واحد مشخص انتخاب کنید.")
            for item, row, plan, visit, owner in batch:
                _insert(c, actor, item, row, plan, visit, owner, instant)
                _track_pending(c, row, plan, today)
            return dict(generated=len(batch), alreadyIssued=len(selected)-len(batch))

        return self.db.run_transaction(release)
