"""Explicit chief activation with a durable idempotency claim and no backlog loss."""
from copy import deepcopy
from datetime import date,datetime,timezone,timedelta
import hashlib
import uuid
from .common import ApiError
from .pm_hash_json import canonical_json
from .pm_responsibility import ELIGIBLE_PM_OWNER
from . import pm_calendar as cal,pm_schedule as schedule,pm_form_info as info
from .pm_service import parse,dump,chief,declared_group_members,validate_date


class PmSetupService:
    def __init__(self,db,pm,configuration=None):self.db=db;self.pm=pm;self.configuration=configuration or {}

    def _enabled(self):return False  # weekly visits always require an explicit chief decision

    def get(self,user,summary=False):
        if not user.active or user.role not in ("head","manager","planner","admin"):raise ApiError(403,"وضعیت راه‌اندازی برنامه برای این حساب در دسترس نیست.")
        return self.build(datetime.now(timezone.utc), summary=summary)

    def build(self, instant, *, summary=False):
        result, _ = self._snapshot(instant, summary=summary)
        return result

    def _snapshot(self, instant, *, summary=False, selected_ids=None):
        """One consistent read. Keep internal replay keys out of both public responses."""
        today = cal.tehran_date(instant)
        year, month, _ = cal.to_persian(today)
        items = []
        activation = {}
        counts = dict(total=0, active=0, ready=0, readyDueThisWeek=0, needsReview=0, supervisorBlocked=0)
        with self.db.transaction(write=False) as c:
            filters, params = "", {}
            if selected_ids:
                params = {f"id{i}": value for i, value in enumerate(sorted(selected_ids))}
                filters = " AND p.id IN (" + ",".join(":" + key for key in params) + ")"
            rows = c.query(
                "SELECT p.*,f.title AS template_title,f.period AS template_period,f.mapping_status,"
                "f.body AS template_body,u.name AS owner_name,u.code AS owner_code,"
                "CASE WHEN " + ELIGIBLE_PM_OWNER + " THEN 1 ELSE 0 END AS eligible_owner "
                "FROM pm_weekly_plans p JOIN pm_templates f ON f.id=p.template_id "
                "LEFT JOIN users u ON u.id=p.supervisor_id WHERE f.mapping_status<>'retired'" +
                filters + " ORDER BY f.hall,f.title,p.id", params,
            )
            templates = [(row, parse(row["template_body"])) for row in rows]
            referenced = info.lookup_assets(c, [code for _, template in templates
                for code in (declared_group_members(template) or info.member_codes(template))],
                [row["asset_id"] for row in rows if row.get("asset_id")], active_only=True)
            assets={a["code"]:a for a in referenced};asset_ids={a["id"] for a in referenced}
            for row, template in templates:
                plan=parse(row["body"]);confirmed=row["mapping_confirmed"]==1;active=row["active"]==1;reasons=[];codes=info.member_codes(template);asset_id=row.get("asset_id")
                missing_codes = [code for code in (declared_group_members(template) or codes) if code not in assets]
                if not confirmed:
                    if row["mapping_status"]!="verified" or template.get("issues") or template.get("unresolvedAssetMembers"):reasons.append("تطبیق اصل برگه و تقویم باید بررسی شود.")
                    meta=info.metadata(template)
                    if template.get("scheduleSourceConflicts") or meta.get("periodConflict"):reasons.append("اختلاف دوره یا موعد منابع باید تعیین تکلیف شود.")
                    projection=deepcopy(meta);projection["sourceCodes"]=codes;info.apply_hall_projection(projection,[assets[code]["hall"] for code in codes if code in assets])
                    if any(projection.get(key) is True for key in ("hallConflict","masterHallConflict","sourceHallConflict")):reasons.append("اختلاف سالنِ برگه و شناسنامه باید بررسی شود.")
                    if not codes or any(code not in assets for code in codes):reasons.append("تجهیز یا فهرست کامل دستگاه‌های برگه تعیین نشده است.")
                    else:asset_id=assets[codes[0]]["id"]
                elif not asset_id or asset_id not in asset_ids:reasons.append("تجهیز معتبر برنامه تعیین نشده است.")
                if confirmed:
                    declared = declared_group_members(template)
                    if declared is not None:
                        member_ids = {assets[code]["id"] for code in declared if code in assets}
                        if not declared or any(code not in assets for code in declared):
                            reasons.append("تجهیزات گروهی در شناسنامه غیرفعال یا ناموجود است. " + "، ".join(missing_codes) if missing_codes else "فهرست تجهیزات گروهی خالی است.")
                        elif asset_id not in member_ids:
                            reasons.append("تجهیز مرجع باید عضو فهرست تجهیزات برگهٔ گروهی باشد.")
                owner = row.get("supervisor_id")
                eligible = bool(row["eligible_owner"])
                blocked = active and confirmed and not eligible
                if blocked:
                    reasons.append("صدور متوقف است. رئیس باید یک سرپرست فعال با واحد مشخص انتخاب کند.")
                elif not eligible:
                    reasons.append("سرپرست مسئول و تیم انجام باید صریح انتخاب شود.")
                try:
                    recurrence = schedule.normalize(plan.get("recurrence"), template)
                except ApiError as error:
                    recurrence = None
                    reasons.append(str(error))
                periodic = recurrence is not None and recurrence["mode"] == "source-period"
                calendar_only = recurrence is not None and recurrence.get("meterPolicy") == "calendar-only"
                if info.period(template).meter_hours is not None and (not confirmed or not calendar_only):
                    reasons.append("مبنای برگهٔ دارای ساعت دستگاه باید توسط رئیس تعیین شود.")
                elif periodic and not calendar_only:
                    reasons.append("موتور ساعت دستگاه هنوز فعال نیست؛ مبنای تقویمی باید صریح توسط رئیس انتخاب شود.")
                if recurrence is not None and not periodic and not (confirmed and calendar_only) and (template.get("calendarEligible") is False or plan.get("calendarEligible") is False):
                    reasons.append("مبنای تقویمی این برگه هنوز تأیید نشده است.")
                reasons+=schedule.non_calendar_blockers(template)
                slots = plan.get("slots", [])
                if recurrence is not None and not periodic and not schedule.has_manual_weeks(slots, recurrence, date.fromisoformat(row["start_date"])):reasons.append("هفتهٔ انجام در تقویم تعیین نشده است.")
                invalid = not isinstance(slots, list) or len(slots) > 48 or any(
                    not isinstance(slot, dict) or type(slot.get("month")) is not int or type(slot.get("week")) is not int
                    or not 1 <= slot["month"] <= 12 or not 1 <= slot["week"] <= 4 for slot in slots
                )
                if not invalid:
                    invalid = len({(slot["month"], slot["week"]) for slot in slots}) != len(slots)
                if invalid:reasons.append("نوبت‌های تقویم معتبر نیستند.")
                open_starts=[]
                ready = not reasons
                counts["total"] += 1
                counts["active"] += int(active)
                counts["ready"] += int(ready and not active)
                counts["needsReview"] += int(not ready)
                counts["supervisorBlocked"] += int(blocked)
                if selected_ids is not None:
                    # edit_plan validates the version, team and equipment again under its write transaction.
                    activation[row["id"]] = dict(
                        version=row["version"], active=active, ready=ready, assetId=asset_id,
                        supervisorId=owner, startDate=row["start_date"], slots=slots,
                        recurrence=plan.get("recurrence"), setupRequestKey=plan.get("setupRequestKey"),
                        setupPayloadHash=plan.get("setupPayloadHash"),
                    )
                    continue
                if summary and (active or not ready):
                    continue
                if recurrence is not None and not invalid:
                    schedule_plan = dict(slots=slots, recurrence=recurrence)
                    for back in (0,1):
                        sy,sm=(year,month-back) if month-back>0 else (year-1,12)
                        if sy<1:continue
                        for window in schedule.windows_for_month(schedule_plan,sy,sm):
                            if date.fromisoformat(row["start_date"]) <= window.start_date <= today < window.end_exclusive_date:
                                open_starts.append(window.start_date.isoformat())
                if ready and not active:
                    counts["readyDueThisWeek"] += len(open_starts)
                if not summary:
                    items.append(dict(
                        planId=row["id"], templateId=row["template_id"], version=row["version"],
                        title=row["template_title"], hall=row["hall"], specialty=row["specialty"],
                        period=row["template_period"], periodInfo=info.period(template).json(),
                        missingMemberCodes=missing_codes if not confirmed or declared_group_members(template) is not None else [],
                        ready=ready, active=active, mappingConfirmed=confirmed, assetId=asset_id,
                        supervisorId=owner, supervisorName=row["owner_name"] if eligible else None,
                        needsSupervisorTransfer=blocked,
                        previousSupervisorName=row["owner_name"] if blocked else None,
                        previousSupervisorCode=row["owner_code"] if blocked else None,
                        slots=deepcopy(slots) if isinstance(slots, list) else [],
                        recurrence=recurrence or dict(mode="annual-slots"), startDate=row["start_date"],
                        dueThisWeek=len(open_starts), openVisitStarts=sorted(open_starts),
                        blockedReasons=list(dict.fromkeys(reasons)),
                    ))
            if selected_ids is not None:
                return None, activation
            counts["issued"] = c.scalar("SELECT COUNT(*) FROM pm_weekly_occurrences")
        result = dict(today=today.isoformat(), defaultStartDate=today.isoformat(),
                      currentWeekStart=(today-timedelta(days=(today.weekday()-5)%7)).isoformat(),
                      workerEnabled=self._enabled(), summary=counts)
        if not summary:
            result["items"] = items
        return result, activation

    def activate(self,user,input,instant=None):
        if not chief(user):raise ApiError(403,"فعال‌سازی برنامه فقط با رئیس است.")
        if not isinstance(input,dict):raise ApiError(400,"درخواست راه‌اندازی باید یک شیء معتبر باشد.")
        try:request_key=str(uuid.UUID(input.get("requestKey","")))
        except (ValueError,TypeError,AttributeError):raise ApiError(400,"شناسهٔ درخواست معتبر نیست.") from None
        reason=input.get("reason","")
        if not isinstance(reason,str) or not 3<=len(reason.strip())<=2000:raise ApiError(400,"علت راه‌اندازی برنامه را وارد کنید.")
        reason=reason.strip();start=validate_date(input.get("startDate"),"شروع برنامه");selected=input.get("plans")
        if not isinstance(selected,list) or not 1<=len(selected)<=250:raise ApiError(400,"بین یک تا ۲۵۰ برنامه انتخاب کنید.")
        ids=set()
        for p in selected:
            if not isinstance(p,dict) or not isinstance(p.get("id"),str) or not 1<=len(p["id"])<=100 or p["id"] in ids or type(p.get("version")) is not int or p["version"]<1:raise ApiError(400,"شناسه یا نسخهٔ برنامه تکراری یا نامعتبر است.")
            ids.add(p["id"])
        if input.get("includePast",True) is not True:raise ApiError(400,"نوبت‌های سررسیدشده از شروع برنامه در فهرست بررسی رئیس حفظ می‌شوند.")
        instant=instant or datetime.now(timezone.utc)
        canonical=dict(startDate=start.isoformat(),includePast=True,reason=reason,plans=[dict(id=p["id"],version=p["version"]) for p in sorted(selected,key=lambda p:p["id"])])
        hash=hashlib.sha256(canonical_json(canonical).encode()).hexdigest()
        def claim(c):
            from .security import assert_live_actor
            assert_live_actor(c,user)
            c.execute("INSERT INTO pm_setup_requests(actor_id,request_key,payload_hash,body,created_at) VALUES(:actor,:key,:hash,:body,:now) ON CONFLICT(actor_id,request_key) DO NOTHING",dict(actor=user.id,key=request_key,hash=hash,body=dump(dict(issueFromDate=start.isoformat(),selection=canonical)),now=cal.utc_text(instant)))
            row=c.one("SELECT payload_hash,body FROM pm_setup_requests WHERE actor_id=:actor AND request_key=:key",dict(actor=user.id,key=request_key))
            if row["payload_hash"]!=hash:raise ApiError(409,"این شناسهٔ درخواست قبلاً با انتخاب دیگری استفاده شده است.")
            return parse(row["body"])["issueFromDate"]
        floor = self.db.run_transaction(claim)
        _, candidates = self._snapshot(instant, selected_ids=ids)
        results = []
        activated = already = 0
        for selected_plan in selected:
            id=selected_plan["id"]
            try:
                current = candidates.get(id)
                if current is None:
                    raise ApiError(404, "برنامه پیدا نشد یا بایگانی شده است.")
                if current.get("setupRequestKey")==request_key:
                    if current.get("setupPayloadHash")!=hash:raise ApiError(409,"این شناسهٔ درخواست قبلاً با انتخاب دیگری استفاده شده است.")
                    if current.get("active") is not True:raise ApiError(409,"برنامه پس از راه‌اندازی تغییر کرده است؛ دوباره بررسی کنید.")
                    already+=1;results.append(dict(id=id,status="already-applied"));continue
                if current["version"]!=selected_plan["version"]:raise ApiError(409,"برنامه هم‌زمان تغییر کرده است؛ تازه‌سازی کنید.")
                if not current["ready"]:raise ApiError(409,"این برنامه به تعیین تکلیف برگه، تجهیز یا موعد نیاز دارد.")
                if current["active"]:raise ApiError(409,"برنامه از قبل فعال است.")
                payload=dict(version=current["version"],reason=reason,assetId=current["assetId"],supervisorId=current["supervisorId"],startDate=max(start.isoformat(),current["startDate"]),slots=current.get("slots",[]),recurrence=current.get("recurrence") or dict(mode="annual-slots"),active=True,mappingConfirmed=True,issueFromDate=max(floor,current["startDate"]),setupRequestKey=request_key,setupPayloadHash=hash)
                self.pm.edit_plan(user,id,payload,instant);activated+=1;results.append(dict(id=id,status="activated"))
            except ApiError as ex:
                raced=None
                if ex.status==409:
                    try:raced=self.pm.plan(user,id)
                    except ApiError:pass
                if raced and raced.get("setupRequestKey")==request_key and raced.get("setupPayloadHash")==hash and raced.get("active") is True:already+=1;results.append(dict(id=id,status="already-applied"))
                else:results.append(dict(id=id,status="failed",error=str(ex)))
        # Activation records eligibility only. Neither activation nor replay can issue orders.
        return dict(activated=activated,alreadyApplied=already,generated=0,issueFromDate=floor,
                    requestKey=request_key,items=results,workerEnabled=False)
