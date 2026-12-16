"""PM recurrence on exact Tehran dates or company calendar weeks."""
from dataclasses import dataclass, asdict
import re
from .common import ApiError
from datetime import date
from . import pm_calendar as cal
from .pm_calendar import MonthSlot, get_week

_DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")


@dataclass(frozen=True)
class PeriodInfo:
    period_class: str
    trigger_kind: str
    interval_months: int | None
    interval_days: int | None
    meter_hours: int | None
    source_text: str

    def json(self):
        return dict(zip(("periodClass", "triggerKind", "intervalMonths", "intervalDays", "meterHours", "sourceText"), asdict(self).values()))


def read_period(original: str) -> PeriodInfo:
    text = original.translate(_DIGITS).replace("\u200c", " ").replace("سالیانه", "سالانه")
    def number(pattern):
        match = re.search(pattern, text)
        return int(match.group(1)) if match else None
    hours, months, days = number(r"(\d+)\s*ساعت"), number(r"(\d+)\s*ما[هه]"), number(r"(\d+)\s*روز")
    if months is None:
        for literal, count in (("یک",1),("دو",2),("سه",3),("چهار",4),("شش",6),("هفت",7),("ده",10),("دوازده",12)):
            if re.search(r"(?<!\w)" + literal + r"\s*ما[هه]", text):
                months = count
                break
    if "ماهانه" in text: months = 1
    if "سالانه" in text: months = 12
    years = number(r"(\d+)\s*سال")
    if years is not None: months = years * 12
    if "یک سال و نیم" in text: months = 18
    if days is None and re.search(r"چهل\s*و\s*پنج\s*روز", text): days = 45
    if days is None and re.search(r"پانزده\s*روز", text): days = 15
    weekly = "هفتگی" in text or re.fullmatch(r"(?:هر\s*)?\d+\s*هفته(?: ای)?", text.strip()) is not None
    category = "weekly" if weekly else {1:"monthly",2:"bimonthly",3:"quarterly",6:"six-monthly",10:"ten-monthly",12:"annual"}.get(months)
    if category is None: category = "multi-year" if months and months > 12 else "other-monthly" if months and months > 0 else "day-interval" if days is not None else "unknown"
    calendar = weekly or months is not None or days is not None
    return PeriodInfo(category, "calendar-and-meter" if hours is not None and calendar else "meter" if hours is not None else "calendar" if calendar else "unknown", months, days, hours, original)


# Schema 13 permits four immutable occurrence keys per Persian month. The
# final day bucket spans 22..31, so intervals of 10+ days never collide.
MIN_DAYS, MAX_DAYS = 10, 3650


def suggestion(period):
    if period.interval_days is not None:
        if MIN_DAYS <= period.interval_days <= MAX_DAYS and period.interval_months is None and period.period_class != "weekly":
            return dict(unit="day", interval=period.interval_days)
        return None
    if period.period_class == "weekly":
        count = re.search(r"(\d+)\s*هفته", period.source_text.translate(_DIGITS))
        interval = int(count.group(1)) if count else 1
        return dict(unit="week", interval=interval) if 1 <= interval <= 48 else None
    if period.interval_months is not None and 1 <= period.interval_months <= 120:
        return dict(unit="month", interval=period.interval_months)
    return None


def _overrides(values):
    if not isinstance(values, list) or len(values) > 480:
        raise ApiError(400, "فهرست اصلاحات هفته‌ها معتبر نیست. حداکثر ۴۸۰ اصلاح مجاز است.")
    output = {}
    for value in values:
        if not isinstance(value, dict) or type(value.get("selected")) is not bool:
            raise ApiError(400, "وضعیت هفتهٔ اصلاحی نامعتبر است.")
        key = tuple(value.get(k) for k in ("year", "month", "week"))
        if any(type(n) is not int for n in key) or not (1300 <= key[0] <= 1600 and 1 <= key[1] <= 12 and 1 <= key[2] <= 4) or key in output:
            raise ApiError(400, "هفتهٔ اصلاحی تکراری یا خارج از محدودهٔ تقویم است.")
        output[key] = dict(year=key[0], month=key[1], week=key[2], selected=value["selected"])
    return [output[k] for k in sorted(output)]


def normalize(input, template):
    if input is None:
        return {"mode": "annual-slots"}
    if not isinstance(input, dict):
        raise ApiError(400, "مبنای تکرار برنامه نامعتبر است.")
    mode = input.get("mode")
    policy = input.get("meterPolicy", "")
    overrides = _overrides(input.get("overrides", []))
    if mode == "annual-slots":
        if policy not in ("", "calendar-only"):
            raise ApiError(400, "در تقویم دستی، هفته‌های انجام و مبنای تقویمی را مشخص کنید.")
        rule = dict(mode=mode, meterPolicy=policy) if policy else dict(mode=mode)
        if overrides:
            rule["overrides"] = overrides
        return rule
    if mode != "source-period":
        raise ApiError(400, "مبنای تکرار برنامه نامعتبر است.")
    from .pm_form_info import period
    if not policy and period(template).meter_hours is None:
        policy = "calendar-only"
    if policy not in ("calendar-only", "meter-only", "whichever-first"):
        raise ApiError(400, "برای برگه دارای ساعت دستگاه، مبنای صدور را صریح تعیین کنید.")
    unit, interval = input.get("unit"), input.get("interval")
    if type(interval) is not int:
        raise ApiError(400, "فاصلهٔ تکرار باید عدد صحیح باشد.")
    rule = dict(mode=mode, unit=unit, interval=interval, meterPolicy=policy)
    if overrides:
        rule["overrides"] = overrides
    if unit == "day":
        if not MIN_DAYS <= interval <= MAX_DAYS:
            raise ApiError(400, "برای دورهٔ روزانه، فاصلهٔ ۱۰ تا ۳۶۵۰ روز و تاریخ اولین نوبت را تعیین کنید.")
        try:
            anchor = date.fromisoformat(input.get("anchorDate"))
            if anchor.isoformat() != input["anchorDate"] or not 1300 <= cal.to_persian(anchor)[0] <= 1600:
                raise ValueError()
        except (ValueError, TypeError):
            raise ApiError(400, "تاریخ اولین نوبت دورهٔ روزانه معتبر نیست.") from None
        return dict(rule, anchorDate=anchor.isoformat())
    year, month, week = (input.get(key) for key in ("anchorYear", "anchorMonth", "week"))
    if unit not in ("week", "month") or not 1 <= interval <= (48 if unit == "week" else 120):
        raise ApiError(400, "واحد یا فاصلهٔ تکرار نامعتبر است.")
    try:
        get_week(year, month, week)
    except ValueError:
        raise ApiError(400, "سال، ماه و هفتهٔ اولین نوبت را معتبر تعیین کنید.") from None
    return dict(rule, anchorYear=year, anchorMonth=month, week=week)


def source_period(plan):
    return plan.get("recurrence", {}).get("mode") == "source-period"


def day_period(plan):
    return source_period(plan) and plan["recurrence"].get("unit") == "day"


def _week_ordinals(plan, year, month):
    if not source_period(plan):
        return sorted(s["week"] for s in plan.get("slots", []) if s.get("month") == month)
    r = plan["recurrence"]
    interval, ay, am, aw = (r[key] for key in ("interval", "anchorYear", "anchorMonth", "week"))
    if type(interval) is not int or interval <= 0:
        raise ValueError("Invalid persisted PM recurrence")
    delta = (year-ay)*12 + month-am
    if r["unit"] == "month":
        weeks = {aw} if delta >= 0 and delta % interval == 0 else set()
    elif r["unit"] == "week":
        weeks = {w for w in range(1,5) if delta*4+w-aw >= 0 and (delta*4+w-aw) % interval == 0}
    else:
        raise ValueError("Invalid persisted PM unit")
    return sorted(weeks)


def _base_windows(plan, year, month):
    if not day_period(plan):
        return [get_week(year, month, w) for w in _week_ordinals(plan, year, month)]
    rule = plan["recurrence"]
    interval = rule["interval"]
    if type(interval) is not int or not MIN_DAYS <= interval <= MAX_DAYS:
        raise ValueError("Invalid persisted day interval")
    anchor = date.fromisoformat(rule["anchorDate"])
    first = cal.from_persian(year, month, 1)
    # Compute each date from the immutable anchor, never from completion time.
    offset = max(0, ((first-anchor).days + interval-1)//interval)*interval - (first-anchor).days
    result = []
    while offset < 31:
        try:
            start = cal.from_persian(year, month, offset + 1)
        except ValueError:  # last day of a short month
            break
        result.append(cal.WeekWindow(year, MonthSlot(month, min(4, offset//7 + 1)), start))
        offset += interval
    return result


def windows_for_month(plan, year, month):
    """Apply one-year exceptions to any rule without shifting its underlying cadence."""
    base = _base_windows(plan, year, month)
    changes = (plan.get("recurrence") or {}).get("overrides", ())
    if not changes:
        return base
    by_week = {w.slot.ordinal: w for w in base}
    for item in changes:
        if item["year"] != year or item["month"] != month:
            continue
        week = item["week"]
        if item["selected"]:
            # An explicitly selected week starts on its Saturday. Untouched
            # day-based visits keep their exact date, including days 29–31.
            by_week[week] = get_week(year, month, week)
        else:
            by_week.pop(week, None)
    return [by_week[key] for key in sorted(by_week)]


def has_manual_weeks(slots, rule, start):
    """An empty annual pattern is valid with at least one dated future selection."""
    return bool(slots) or any(
        item["selected"] and get_week(item["year"], item["month"], item["week"]).start_date >= start
        for item in rule.get("overrides", ())
    )


def slots_for_month(plan, year, month):
    return [w.slot for w in windows_for_month(plan, year, month)]


def year_slots(plan, year):
    result = []
    for month in range(1, 13):
        for window in windows_for_month(plan, year, month):
            slot = dict(month=month, week=window.slot.ordinal)
            if day_period(plan):
                slot.update(startDate=window.start_date.isoformat(), day=cal.to_persian(window.start_date)[2])
            result.append(slot)
    return result


def non_calendar_blocker_codes(template):
    from .pm_form_info import has_activities, empty_pump_roster
    return (["control-form"] if template.get("formKind")=="control" else []) + ([] if has_activities(template) else ["no-activities"]) + (["missing-group-members"] if empty_pump_roster(template) else [])


def non_calendar_blockers(template):
    labels={"control-form":"برگهٔ کنترل تحویل اسناد، فعالیت اجرایی یک دستگاه نیست.","no-activities":"برگه فعالیت اجرایی مشخصی ندارد.","missing-group-members":"فعالیت‌ها آماده؛ فهرست پمپ‌های سالن "+template.get("hall","")+" تکمیل شود."}
    return [labels[code] for code in non_calendar_blocker_codes(template)]
