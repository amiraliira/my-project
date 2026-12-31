"""Reproduce the retired automatic issuer only for pre-update database fixtures."""
from copy import deepcopy
from datetime import datetime, date, timezone
import uuid
from pak_maintenance.pm_service import PmService, parse, dump, cal, schedule, ApiError, audit, ELIGIBLE_PM_OWNER


class FixturePmService(PmService):
    def has_due(self,instant=None,actor=None):
        instant=instant or datetime.now(timezone.utc)
        with self.db.connect() as c:
            return bool(c.scalar("SELECT CASE WHEN EXISTS(SELECT 1 FROM pm_weekly_plans p JOIN pm_templates f ON f.id=p.template_id AND f.mapping_status<>'retired' JOIN users u ON u.id=p.supervisor_id AND "+ELIGIBLE_PM_OWNER+" WHERE p.active=1 AND p.mapping_confirmed=1 AND p.next_scan<=:today"+(" AND p.supervisor_id=:owner" if actor and actor.role=="supervisor" else "")+") THEN 1 ELSE 0 END",dict(today=cal.tehran_date(instant).isoformat(),owner=actor.id if actor else None)))

    def generate(self,instant=None,actor=None):
        if actor and (not actor.active or actor.role not in ("head","manager","admin","planner","supervisor")):raise ApiError(403,"صدور برنامه برای این حساب مجاز نیست.")
        instant=instant or datetime.now(timezone.utc);today=cal.tehran_date(instant);iso=today.isoformat()
        def operation(c):
            if actor:
                from .security import assert_live_actor
                assert_live_actor(c,actor)
            count=0
            plans=c.query("SELECT p.* FROM pm_weekly_plans p JOIN pm_templates f ON f.id=p.template_id AND f.mapping_status<>'retired' JOIN users u ON u.id=p.supervisor_id AND "+ELIGIBLE_PM_OWNER+" WHERE p.active=1 AND p.mapping_confirmed=1 AND p.next_scan<=:today"+(" AND p.supervisor_id=:owner" if actor and actor.role=="supervisor" else "")+" ORDER BY p.next_scan,p.id LIMIT 25"+("" if c.is_sqlite else " FOR UPDATE OF p"),dict(today=iso,owner=actor.id if actor else None))
            for row in plans:
                p=parse(row["body"]);cursor=row["cursor_month"];current=cal.month_key(today);next_scan=iso;activation=date.fromisoformat(row["start_date"]);effective=cal.parse_utc(p["effectiveFromUtc"])
                for _ in range(24):
                    if cursor>current or count>=100:break
                    future=[]
                    for window in schedule.windows_for_month(p,cursor//100,cursor%100):
                        slot = window.slot
                        start_utc,end_utc=window.utc_window()
                        if window.start_date<activation or start_utc<effective:continue
                        if start_utc>instant:future.append(window.start_date);continue
                        identity=dict(id=row["id"],year=window.persian_year,month=slot.month,week=slot.ordinal)
                        if c.scalar("SELECT COUNT(*) FROM pm_weekly_occurrences WHERE plan_id=:id AND persian_year=:year AND month=:month AND week=:week",identity):continue
                        args=dict(template=row["template_id"],minimum=p.get("minimumTemplateVersion",1),start=cal.utc_text(start_utc))
                        revision=c.one("SELECT revision,body FROM pm_template_revisions WHERE template_id=:template AND revision>=:minimum AND created_at<=:start ORDER BY revision DESC LIMIT 1",args) or c.one("SELECT revision,body FROM pm_template_revisions WHERE template_id=:template AND revision>=:minimum ORDER BY revision LIMIT 1",args)
                        if revision is None:raise ApiError(409,"نسخهٔ منتشرشدهٔ برگه پیدا نشد؛ صدور متوقف شد.")
                        template=parse(revision["body"]);order=str(uuid.uuid4());created=cal.utc_text(instant)
                        body=dict(type="PM",assetId=row["asset_id"],title=template.get("title",""),description="",workDate=window.start_date.isoformat(),dueDate=window.end_date.isoformat(),startTime="",endTime="",durationMinutes=0,assigneeId=None,participants=[],parts=[],checklist=[],downtimeMinutes=0,productionStopped=False,pmWeeklyPlanId=row["id"],pmSheet=dict(id=row["template_id"],version=revision["revision"],source=deepcopy(template.get("source"))),pmResults={},pmAssetCodes=deepcopy(p.get("assetCodes",[])),pmWindow=dict(year=window.persian_year,month=slot.month,week=slot.ordinal,startDate=window.start_date.isoformat(),endDate=window.end_date.isoformat(),startUtc=cal.utc_text(start_utc),endUtc=cal.utc_text(end_utc)),pmSpecialty=row["specialty"],pmSupervisorId=row["supervisor_id"])
                        c.execute("INSERT INTO orders(id,number,version,workflow_revision,type,status,asset_id,created_by,assignee_id,work_date,due_date,body,title,description,duration_minutes,created_at,updated_at) VALUES(:id,:number,1,1,'PM','draft',:asset,:owner,NULL,:start,:end,:body,:title,'',0,:created,:created)",dict(id=order,number=f"PMW-{window.key}-{order.replace('-','')}",asset=row["asset_id"],owner=row["supervisor_id"],start=window.start_date.isoformat(),end=window.end_date.isoformat(),body=dump(body),title=body["title"],created=created))
                        for member in p.get("assetIds",[]):c.execute("INSERT INTO pm_weekly_assets(order_id,asset_id) VALUES(:order,:member)",dict(order=order,member=member))
                        args=dict(identity,order=order,version=row["version"],template=row["template_id"],templateVersion=revision["revision"],start=cal.utc_text(start_utc),end=cal.utc_text(end_utc),spec=row["specialty"],owner=row["supervisor_id"])
                        c.execute("INSERT INTO pm_weekly_occurrences(plan_id,persian_year,month,week,order_id,plan_version,template_id,template_version,start_utc,end_utc,specialty,supervisor_id) VALUES(:id,:year,:month,:week,:order,:version,:template,:templateVersion,:start,:end,:spec,:owner)",args)
                        audit(c,None,"issue-weekly-pm","order",order,dict(planId=row["id"],planVersion=row["version"],templateId=row["template_id"],templateVersion=revision["revision"],slot=window.key,supervisorId=row["supervisor_id"]))
                        count+=1
                        if count>=100:break
                    if count>=100:next_scan=iso;break
                    if future:next_scan=min(future).isoformat();break
                    cursor=cal.next_month(cursor);next_scan=cal.from_persian(cursor//100,cursor%100,1).isoformat()
                c.execute("UPDATE pm_weekly_plans SET cursor_month=:cursor,next_scan=:next WHERE id=:id AND version=:version",dict(cursor=cursor,next=next_scan,id=row["id"],version=row["version"]))
            return count
        return self.db.run_transaction(operation)

