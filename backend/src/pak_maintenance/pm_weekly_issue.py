"""Read-only planning weeks and explicit, atomic release by the technical head."""
from collections import defaultdict
from datetime import datetime, timezone
from hashlib import sha256
from uuid import uuid4

from . import pm_calendar as cal, pm_schedule
from .common import ApiError, dumps
from .pm_responsibility import ELIGIBLE_PM_OWNER, owner_sql
from .pm_service import pending_month_from_slots, parse, require_chief, template_view, validate_date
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
    clause = " AND p.id=ANY(:plans)" if selection else ""
    return c.query(
        "SELECT p.*, f.title, u.name AS owner_name,"
        " CASE WHEN " + ELIGIBLE_PM_OWNER + " THEN 1 ELSE 0 END AS eligible"
        " FROM pm_weekly_plans p JOIN pm_templates f ON p.template_id=f.id"
        " LEFT JOIN users u ON u.id=p.supervisor_id"
        " WHERE p.active=1 AND p.mapping_confirmed=1 AND f.mapping_status<>'retired'"
        + clause + " ORDER BY p.id", dict(plans=list(selection or ())))


def _issued(c, window, selection=None):
    rows = c.query(
        "SELECT w.*,o.title,p.hall,u.name AS owner_name,u.id AS actual_owner "
        "FROM pm_weekly_occurrences w JOIN orders o ON w.order_id=o.id "
        "JOIN pm_weekly_plans p ON p.id=w.plan_id LEFT JOIN users u ON u.id=" + owner_sql("w") +
        " WHERE w.persian_year=:y AND w.month=:m AND w.week=:w" +
        (" AND w.plan_id=ANY(:plans)" if selection else ""),
        dict(y=window.persian_year, m=window.slot.month, w=window.slot.ordinal, plans=list(selection or ())))
    return {r['plan_id']: r for r in rows}


def _revisions(c, plans):
    versions = defaultdict(list)
    for row in c.query("SELECT template_id,revision,created_at FROM pm_template_revisions "
                       "WHERE template_id=ANY(:templates) ORDER BY revision",
                       dict(templates=sorted({p["template_id"] for p in plans}))):
        versions[row["template_id"]].append((row["revision"], row["created_at"]))
    return versions


def _snapshots(c, scheduled):
    """Fetch only the selected revisions and only the fields needed for issuance."""
    keys = sorted({(row["template_id"], version) for row, _, _, version in scheduled if version})
    if not keys:
        return {}
    rows = c.query(
        "SELECT r.template_id,r.revision,r.body::json->>'title' AS title,"
        "(r.body::json->'source')::text AS source FROM pm_template_revisions r "
        "JOIN unnest(:templates::text[],:versions::integer[]) picked(id,v) "
        "ON r.template_id=picked.id AND r.revision=picked.v",
        dict(templates=[k[0] for k in keys], versions=[k[1] for k in keys]))
    return {(r["template_id"], r["revision"]): r for r in rows}


def _scheduled(row, plan, window):
    for visit in pm_schedule.windows_for_month(plan, window.persian_year, window.slot.month):
        if (visit.slot == window.slot and visit.start_date.isoformat() >= row["start_date"]
                and visit.utc_window()[0] >= cal.parse_utc(plan["effectiveFromUtc"])):
            return visit
    return None


def _entries(c, window, today, selected=None, *, plans=None, versions=None):
    """Use the same keys as the annual calendar, even for an old exact-day recurrence."""
    existing = _issued(c, window, selected)
    for key, old in existing.items():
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
    summary_only = versions is not None
    if versions is None:
        versions = _revisions(c, plans)
    scheduled = []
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
        scheduled.append((row, plan, visit, revision))
    snapshots = {} if summary_only else _snapshots(c, scheduled)
    for row, plan, visit, revision in scheduled:
        if revision and not summary_only:
            snapshot = snapshots.get((row["template_id"], revision))
            if not snapshot:
                raise ApiError(409, "نسخهٔ منتشرشدهٔ برگه پیدا نشد.")
            row = dict(row, title=snapshot["title"] or "", form_source=parse(snapshot["source"]))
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


def _order(item, row, plan, visit, owner):
    order = str(uuid4())
    start, end = map(cal.utc_text, visit.utc_window())
    stamp = dict(year=visit.persian_year, month=visit.slot.month, week=visit.slot.ordinal,
                 startDate=item["startDate"], endDate=item["endDate"], startUtc=start, endUtc=end)
    body = dict(type="PM", assetId=row["asset_id"], title=item["title"],
                description="", workDate=item["startDate"], dueDate=item["endDate"],
                startTime="", endTime="", durationMinutes=0, assigneeId=None, participants=[],
                parts=[], checklist=[], downtimeMinutes=0, productionStopped=False,
                pmWeeklyPlanId=row["id"], pmSheet=dict(id=item["templateId"], version=item["templateVersion"],
                source=row["form_source"]), pmResults={}, pmAssetCodes=plan.get("assetCodes", []),
                pmWindow=stamp, pmSpecialty=row["specialty"], pmSupervisorId=owner)
    return dict(id=order, number=f"PMW-{visit.key}-{order.replace('-', '')}", asset=row["asset_id"],
                owner=owner, work_date=item["startDate"], due_date=item["endDate"], body=dumps(body),
                title=body["title"])


def _insert_batch(c, actor, batch, instant):
    """Keep foreign-key order and every individual audit event in one transaction."""
    created = cal.utc_text(instant)
    orders, assets, occurrences, events = [], [], [], []
    for item, row, plan, visit, owner in batch:
        order = _order(item, row, plan, visit, owner)
        orders.append(order)
        assets.extend(dict(order_id=order["id"], asset_id=member) for member in plan.get("assetIds", []))
        start, end = map(cal.utc_text, visit.utc_window())
        occurrences.append(dict(plan_id=row["id"], persian_year=visit.persian_year, month=visit.slot.month,
                                week=visit.slot.ordinal, order_id=order["id"], plan_version=row["version"],
                                template_id=row["template_id"], template_version=item["templateVersion"],
                                start_utc=start, end_utc=end, specialty=row["specialty"], supervisor_id=owner))
        details = dict(planId=row["id"], planVersion=row["version"], templateId=row["template_id"],
                       templateVersion=item["templateVersion"], slot=visit.key, supervisorId=owner,
                       plannedSupervisorId=row["supervisor_id"], manual=True)
        events.append(dict(id=str(uuid4()), entity_id=order["id"], details=dumps(details)))
    c.execute("""INSERT INTO orders(id,number,version,workflow_revision,type,status,asset_id,created_by,
                 assignee_id,work_date,due_date,body,title,description,duration_minutes,created_at,updated_at)
                 SELECT id,number,1,1,'PM','draft',asset,owner,NULL,work_date,due_date,body,title,'',0,:stamp,:stamp
                 FROM json_to_recordset(:rows::json) AS r(id text,number text,asset text,owner text,
                 work_date text,due_date text,body text,title text)""", dict(rows=dumps(orders), stamp=created))
    c.execute("""INSERT INTO pm_weekly_assets(order_id,asset_id)
                 SELECT order_id,asset_id FROM json_to_recordset(:rows::json) AS r(order_id text,asset_id text)""",
              dict(rows=dumps(assets)))
    c.execute("""INSERT INTO pm_weekly_occurrences(plan_id,persian_year,month,week,order_id,plan_version,
                 template_id,template_version,start_utc,end_utc,specialty,supervisor_id)
                 SELECT plan_id,persian_year,month,week,order_id,plan_version,template_id,template_version,
                 start_utc,end_utc,specialty,supervisor_id FROM json_to_recordset(:rows::json)
                 AS r(plan_id text,persian_year integer,month integer,week integer,order_id text,plan_version integer,
                 template_id text,template_version integer,start_utc text,end_utc text,specialty text,supervisor_id text)""",
              dict(rows=dumps(occurrences)))
    c.execute("""INSERT INTO audit(id,actor_id,actor_name,action,entity,entity_id,details,created_at)
                 SELECT id,:actor,:name,'issue-weekly-pm','order',entity_id,details,:stamp
                 FROM json_to_recordset(:rows::json) AS r(id text,entity_id text,details text)""",
              dict(rows=dumps(events), actor=actor.id, name=actor.name, stamp=created))


def _track_pending(c, batch, today):
    """Read settled slots once, including newly inserted visits, but never skip a gap."""
    current = cal.month_key(today)
    plans = [(row, plan) for _, row, plan, _, _ in batch if row["cursor_month"] <= current]
    if not plans:
        return
    issued = defaultdict(set)
    for slot in c.query("""SELECT w.plan_id,w.persian_year,w.month,w.week FROM pm_weekly_occurrences w
                           JOIN pm_weekly_plans p ON p.id=w.plan_id
                           WHERE w.plan_id=ANY(:plans) AND w.persian_year BETWEEN p.cursor_month/100 AND :last""",
                        dict(plans=[row["id"] for row, _ in plans], last=current // 100)):
        issued[slot["plan_id"]].add((slot["persian_year"], slot["month"], slot["week"]))
    updates = []
    for row, plan in plans:
        cursor = pending_month_from_slots(row, plan, current, issued[row["id"]])
        updates.append(dict(id=row["id"], cursor_month=cursor,
                            next_scan=cal.from_persian(cursor // 100, cursor % 100, 1).isoformat()))
    c.execute("""UPDATE pm_weekly_plans p SET cursor_month=r.cursor_month,next_scan=r.next_scan
                 FROM json_to_recordset(:rows::json) AS r(id text,cursor_month integer,next_scan text)
                 WHERE p.id=r.id""", dict(rows=dumps(updates)))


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
            plans = _plans(c)
            versions = _revisions(c, plans)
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
            c.query("SELECT id FROM pm_weekly_plans WHERE id=ANY(:plans) ORDER BY id FOR UPDATE",
                    dict(plans=sorted(selected)))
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
            if batch:
                owners = sorted({b[-1] for b in batch})
                locked = c.query("SELECT u.id FROM users u WHERE u.id=ANY(:owners) AND " + ELIGIBLE_PM_OWNER +
                                 " ORDER BY u.id FOR SHARE", dict(owners=owners))
                if len(locked) != len(owners):
                    raise ApiError(409, "سرپرست فعال با واحد مشخص انتخاب کنید.")
                _insert_batch(c, actor, batch, instant)
                _track_pending(c, batch, today)
            return dict(generated=len(batch), alreadyIssued=len(selected)-len(batch))

        return self.db.run_transaction(release)
