"""Classify source declarations without confusing approval state and cadence."""
from copy import deepcopy
import re
from .common import ApiError
from .pm_schedule import read_period, non_calendar_blocker_codes, _DIGITS


def cells(template):
    return (cell for table in template.get("tables",[]) for row in table.get("rows",[]) for cell in row.get("cells",[]) if isinstance(cell,dict))


def execution_sheet(template):
    """Project per-task results for lubrication forms without answer cells.

    The source revision and its downloaded file stay intact. Coordinates in
    the frozen revision keep the same answer keys across drafts and archives,
    including repeated tasks on different pieces of equipment.
    """
    if template.get("formKind") != "lubrication" or any(c.get("editable") for c in cells(template)):
        return template

    def field(identifier, text, *, editable=False):
        return dict(id=identifier, text=text, editable=editable, activity=False, colSpan=1)

    prefix = "lubrication-results-v1"
    rows = [dict(id=prefix + "-header", cells=[
        field(prefix + "-task", "دستگاه و فعالیت روانکاری"),
        field(prefix + "-result", "نتیجهٔ انجام کار"),
    ])]
    for t, table in enumerate(template.get("tables", []), 1):
        source_rows = table.get("rows", [])
        if not source_rows:
            continue
        headings = [c.get("text", "").strip() for c in source_rows[0].get("cells", [])]
        has_equipment = headings[-2:] == ["نام دستگاه", "کد دستگاه"]
        for r, source_row in enumerate(source_rows, 1):
            entries = source_row.get("cells", [])
            for col, activity in enumerate(entries, 1):
                if activity.get("activity") is not True or not (activity.get("text") or "").strip():
                    continue
                key = f"{prefix}-{t}-{r}-{col}"
                labels = [f"جدول {t}، ردیف {r}"]
                if has_equipment and col <= len(entries) - 2:
                    labels.extend(c["text"] for c in reversed(entries[-2:]) if c.get("text"))
                labels.append(activity["text"])
                rows.append(dict(id=key + "-row", cells=[
                    field(key + "-label", " · ".join(labels)), field(key, "", editable=True),
                ]))
    if len(rows) == 1:
        return template
    answers = dict(id=prefix, direction="rtl", rows=rows)
    sheet = dict(template, tables=[*template["tables"], answers])
    if template.get("bodyBlocks"):
        sheet["bodyBlocks"] = [*template["bodyBlocks"], dict(type="table", id=prefix + "-block", tableId=prefix)]
    return sheet


def lookup_assets(c,codes=(),ids=(),*,active_only=False):
    """Fetch only referenced members, in portable bounded parameter batches."""
    found={}
    for column,values in (("code",codes),("id",ids)):
        values=list(dict.fromkeys(values))
        for start in range(0,len(values),400):
            params={f"m{i}":value for i,value in enumerate(values[start:start+400])}
            expression=",".join(":"+key for key in params)
            active = " AND active=1" if active_only else ""
            for row in c.query(f"SELECT id,code,name,hall FROM assets WHERE {column} IN ({expression})" + active,params):found[row["id"]]=row
    return list(found.values())


def member_codes(template): return list(dict.fromkeys(x for x in template.get("assetMemberCodes",[]) if isinstance(x,str) and x))


def period(template):
    declaration=next((d.get("text","") for d in template.get("originalPeriodDeclarations",[]) if (d.get("text") or "").strip()),None)
    return read_period(declaration if declaration is not None else template.get("period") or "")


def family(template):
    kind,title=template.get("formKind"),template.get("title","")
    return "control" if kind=="control" else "lubrication" if kind=="lubrication" else "pumps" if kind=="grouped-inspection" and "پمپ" in title else "tanks" if kind=="grouped-inspection" and "مخازن" in title else "equipment"


def family_label(value): return {"pumps":"پمپ‌ها","tanks":"مخازن","lubrication":"سرویس و روانکاری","control":"کنترل اسناد"}.get(value,"دستگاه‌ها")


def period_label(value):
    if value.startswith("weeks-"):
        number = value[6:].translate(str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹"))
        return f"هر {number} هفته"
    return {
        "weekly": "هفتگی", "biweekly": "دو هفته‌ای (۱۵ روزه)", "monthly": "ماهانه",
        "six-weekly": "شش هفته‌ای (۴۵ روزه)", "bimonthly": "دوماهه", "quarterly": "سه‌ماهه",
        "four-monthly": "چهارماهه", "five-monthly": "پنج‌ماهه", "six-monthly": "شش‌ماهه",
        "seven-monthly": "هفت‌ماهه", "eight-monthly": "هشت‌ماهه", "nine-monthly": "نه‌ماهه",
        "ten-monthly": "ده‌ماهه", "eleven-monthly": "یازده‌ماهه", "annual": "سالانه",
        "multi-year": "دوره بلندمدت", "other-monthly": "سایر دوره‌های ماهانه",
        "day-interval": "روز دقیق",
    }.get(value, "بدون دوره اجرایی")


def period_conflict(declarations):
    periods = [read_period(d["text"]) for d in declarations if (d.get("text") or "").strip()]
    return any(p.conflict for p in periods) or len({p.signature() for p in periods}) > 1


def hall_order(value): return {"فرآیند":0,"فرایند":0,"شیر":1,"ماست":2,"خامه و کره":3,"تأسیسات":4,"تاسیسات":4,"اداری":5}.get(value,6)


def period_order(form):
    if form.get("intervalWeeks") is not None:
        return form["intervalWeeks"]
    if form.get("intervalDays") is not None:
        return form["intervalDays"] / 7
    return 10000


def empty_pump_roster(template): return family(template)=="pumps" and not member_codes(template)


def has_activities(template): return any(c.get("activity") is True and str(c.get("text","")).strip() for c in cells(template))


def normalize_search(value):
    value=value or ""
    value=value.translate(_DIGITS).replace("ي","ی").replace("ك","ک").replace("آ","ا").replace("\u200c"," ")
    value=re.sub(r"(?<=[0-9])\s*[-‐‑–—−]\s*(?=[0-9])","-",value)
    return re.sub(r"\s+"," ",value).strip()


def canonical_hall(value):
    value=normalize_search(value)
    aliases={"شیر":("milk","شیر","بسته بندی شیر","سالن بسته بندی شیر","سالن بسته بندی مایعات"),"فرآیند":("process","فرایند","سالن فرایند"),"ماست":("yogurt","ماست","سالن بسته بندی ماست","سالن فرایند ماست","سالن ماست یونانی"),"خامه و کره":("cream","خامه و کره","سالن بسته بندی خامه وکره","سالن بسته بندی خامه و کره"),"تأسیسات":("utilities","تأسیسات","تاسیسات"),"اداری":("office","اداری","سالن اداری")}
    return next((hall for hall,values in aliases.items() if value in values),"")


def apply_hall_projection(form,master_halls):
    source,header=form.get("sourceHall", ""),form.get("headerHall") or ""
    halls=list(dict.fromkeys(canonical_hall(h) for h in master_halls))
    codes=form.get("sourceCodes",form.get("memberCodes",[]))
    agreement=len(codes)==1 and len(halls)==1 and bool(header) and halls[0]==header
    unit=canonical_hall(source)=="تأسیسات" and header not in ("","تأسیسات")
    form.update(displayHallDerived=agreement and unit,hall=header if agreement and unit else source,responsibilityHall=source)
    form["hallConflict"]=bool(form.get("hallConflict")) or bool(header and (any(h and h!=header for h in halls) or header!=canonical_hall(source) and not(agreement and unit)))


def metadata(template):
    p=period(template); declarations=template.get("originalPeriodDeclarations",[])
    conflict = p.conflict or period_conflict(declarations)
    halls=list(dict.fromkeys(canonical_hall(d.get("hall","")) for d in template.get("originalHallDeclarations",[]) if canonical_hall(d.get("hall",""))))
    count=sum(1 for c in cells(template) if c.get("activity") is True and str(c.get("text","")).strip())
    return dict(period=p.source_text,periodClass=p.period_class,periodLabel=period_label(p.period_class),periodInfo=p.json(),intervalWeeks=p.interval_weeks,intervalMonths=p.interval_months,intervalDays=p.interval_days,meterHours=p.meter_hours,triggerKind=p.trigger_kind,periodSource="original-declaration" if declarations else "imported-period",sourcePeriodDeclarations=deepcopy(declarations),periodConflict=conflict,family=family(template),familyLabel=family_label(family(template)),groupRosterEditable=empty_pump_roster(template) or template.get("workingRoster") is not None,sourceHall=template.get("hall",""),headerHall=halls[0] if len(halls)==1 else None,hallConflict=len(halls)>1,sourceHallDeclarations=deepcopy(template.get("originalHallDeclarations",[])),hasExecutableActivities=count>0,activityCount=count,nonCalendarBlockerCodes=non_calendar_blocker_codes(template))


def equipment_label(form,names=None):
    hall=form.get("hall",""); f=form.get("family")
    if f=="pumps": return "پمپ‌های سالن "+hall
    if f=="tanks": return "مخازن سالن "+hall
    codes=form.get("memberCodes",form.get("sourceCodes",[]))
    if len(codes)==1: return codes[0]+" · "+(names or {}).get(codes[0],form.get("title",""))
    return "گروه تجهیزات "+hall if len(codes)>1 else form.get("title","")


def apply_working_roster(template,codes,c):
    if not(empty_pump_roster(template) or template.get("workingRoster") is not None): raise ApiError(400,"فهرست اصلی اعضای این برگه گروهی حفظ می‌شود.")
    table=next((t for t in template.get("tables",[]) if t.get("sourceSheet")),None)
    if table is None: raise ApiError(409,"قالب اصلی برگه گروهی پیدا نشد.")
    rows=[r for r in table.get("rows",[]) if 4<=r.get("sourceRow",0)<=49]
    if not codes or len(codes)>len(rows) or len(set(codes))!=len(codes): raise ApiError(400,"کدهای واقعی پمپ‌ها را بدون تکرار و در ظرفیت برگه وارد کنید.")
    permitted={"شیر":["شیر","سالن بسته بندی شیر"],"فرآیند":["فرآیند","سالن فرایند"],"فرایند":["فرآیند","سالن فرایند"],"ماست":["ماست","سالن بسته بندی ماست","سالن فرایند ماست"],"خامه و کره":["خامه و کره","سالن بسته بندی خامه وکره"]}.get(template.get("hall"),[template.get("hall")])
    permitted={normalize_search(h) for h in permitted}
    members=[]
    for code in codes:
        if not re.fullmatch(r"39-[0-9]+",code): raise ApiError(400,"اعضای این برگه باید کد معتبر پمپ داشته باشند.")
        member=c.one("SELECT name,hall FROM assets WHERE code=:code",{"code":code})
        if member is None: raise ApiError(400,f"پمپ {code} در شناسنامه تجهیزات موجود نیست.")
        if normalize_search(member["hall"]) not in permitted: raise ApiError(400,f"پمپ {code} متعلق به سالن این برگه نیست؛ ابتدا سالن پمپ را در شناسنامه تجهیزات اصلاح کنید.")
        members.append(member)
    if member_codes(template)==codes: return False
    for index,row in enumerate(rows):
        for cell in row.get("cells",[]):
            column=cell.get("sourceRef",{}).get("column",0)
            if not 1<=column<=9: continue
            cell["text"]=(members[index]["name"] if column==1 else codes[index] if column==2 else "") if index<len(members) else ""
            cell["editable"]=index<len(members) and 4<=column<=7
    template["assetMemberCodes"]=list(codes); template["assetMembers"]=[dict(code=code,workingRoster=True) for code in codes]
    template["workingRoster"]=dict(source="chief-explicit-selection",originalRosterEmpty=True,memberCodes=list(codes))
    template["issues"]=[i for i in template.get("issues",[]) if i!="no-actual-activities"]
    return True
