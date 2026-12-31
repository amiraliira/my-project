"""PM recurrence on exact Tehran dates or company calendar weeks."""
from dataclasses import dataclass
import re
from .common import ApiError
from datetime import date
from . import pm_calendar as cal
from .pm_calendar import MonthSlot, get_week

_DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")


# The factory uses 12 Persian months of four planning weeks. These specific
# names on source sheets are labels, not durations measured in 24-hour days.
# Persisted unit="day" rules, including 15 and 45, are always literal dates.
DAY_ALIASES = {15: 2, 30: 4, 45: 6, 60: 8, 90: 12}
_WEEK_CLASSES = {
    1: "weekly", 2: "biweekly", 4: "monthly", 6: "six-weekly", 8: "bimonthly",
    12: "quarterly", 16: "four-monthly", 20: "five-monthly", 24: "six-monthly",
    28: "seven-monthly", 32: "eight-monthly", 36: "nine-monthly", 40: "ten-monthly",
    44: "eleven-monthly", 48: "annual",
}
_NUMBERS = {
    "یک": 1, "دو": 2, "سه": 3, "چهار": 4, "پنج": 5, "شش": 6, "هفت": 7, "هشت": 8,
    "نه": 9, "ده": 10, "یازده": 11, "دوازده": 12, "پانزده": 15, "بیست": 20,
    "سی": 30, "چهل و پنج": 45, "شصت": 60, "نود": 90,
}
_COUNT = r"\d+|" + "|".join(_NUMBERS)
_COUNT_UNIT = re.compile(r"(?<![\w.+-])(" + _COUNT + r")\s*(هفته|هفتگی|ماه|سال|روز|ساعت)")
_ADJECTIVE = re.compile(r"(?<![\w.+-])(?:(?P<count>" + _COUNT + r")\s*)?(هفتگی|ماهانه|سالانه)")
_UNITS = {"هفتگی": "هفته", "ماهانه": "ماه", "سالانه": "سال"}


@dataclass(frozen=True)
class PeriodInfo:
    period_class: str
    trigger_kind: str
    interval_months: int | None
    interval_days: int | None
    meter_hours: int | None
    source_text: str
    interval_weeks: int | None = None
    conflict: bool = False

    def json(self):
        return dict(periodClass=self.period_class, triggerKind=self.trigger_kind,
                    intervalMonths=self.interval_months, intervalDays=self.interval_days,
                    intervalWeeks=self.interval_weeks, meterHours=self.meter_hours,
                    sourceText=self.source_text)

    def signature(self):
        # Different spellings of one planning cadence are compatible. A meter
        # condition is independent and must not disappear during comparison.
        return (self.interval_weeks, self.interval_days if self.interval_weeks is None else None,
                self.meter_hours, self.trigger_kind)


def read_period(original: str) -> PeriodInfo:
    text = original.translate(_DIGITS).replace("\u200c", " ").replace("ي", "ی").replace("ك", "ک")
    text = " ".join(text.replace("سالیانه", "سالانه").split())
    text = re.sub(r"(?<!\w)(?:1|یک)\s*سال\s*و\s*نیم", "18 ماه", text)
    text = re.sub(r"(?<!\w)هر\s+(?=(?:هفته|ماه|سال)(?!\w))", "1 ", text)
    # Apply the default of one only to a standalone adjective. In «دو هفتگی»
    # the explicit count survives both a space and a normalized half-space.
    text = _ADJECTIVE.sub(lambda m: (m["count"] or "1") + " " + _UNITS[m[2]], text)
    numbers = {"روز": set(), "هفته": set(), "ماه": set(), "ساعت": set()}
    for raw, unit in _COUNT_UNIT.findall(text):
        amount = int(raw) if raw.isdecimal() and len(raw) <= 9 else _NUMBERS.get(raw, 0)
        if unit == "سال":
            unit, amount = "ماه", amount * 12
        elif unit == "هفتگی":
            unit = "هفته"
        numbers[unit].add(amount)
    days, weeks, months, hours = (min(numbers[k], default=None) for k in ("روز", "هفته", "ماه", "ساعت"))
    candidates = {value for value in (weeks, months * 4 if months else None, DAY_ALIASES.get(days))
                  if value is not None}
    conflict = (any(len(values) > 1 or 0 in values for values in numbers.values())
                or len(candidates) > 1 or bool(candidates and days is not None and days not in DAY_ALIASES))
    slots = next(iter(candidates)) if candidates and not conflict else None
    if slots is not None:
        category = _WEEK_CLASSES.get(slots, "multi-year" if months and months > 12 else f"weeks-{slots}")
    else:
        category = "day-interval" if days is not None and not conflict else "unknown"
    calendar = days is not None or slots is not None
    kind = ("calendar-and-meter" if calendar else "meter") if hours is not None else ("calendar" if calendar else "unknown")
    return PeriodInfo(category, kind, months, days, hours, original, slots, conflict)


# Schema 13 permits four immutable occurrence keys per Persian month. The
# final day bucket spans 22..31, so intervals of 10+ days never collide.
MIN_DAYS, MAX_DAYS = 10, 3650


def suggestion(period):
    if period.conflict:
        return None
    if period.interval_months is not None and 1 <= period.interval_months <= 120:
        return dict(unit="month", interval=period.interval_months)
    if period.interval_weeks is not None and 1 <= period.interval_weeks <= 48:
        return dict(unit="week", interval=period.interval_weeks)
    if period.interval_days is not None and MIN_DAYS <= period.interval_days <= MAX_DAYS:
        return dict(unit="day", interval=period.interval_days)
    return None


def rule_weeks(rule):
    """Return the interval of a stored periodic rule in company week slots."""
    if not rule or rule.get("mode", "source-period") != "source-period":
        return None
    interval = rule.get("interval")
    if type(interval) is not int or interval <= 0:
        return None
    if rule.get("unit") == "week":
        return interval
    if rule.get("unit") == "month":
        return interval * 4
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


def year_projection(plan, year, issued=()):
    """Return the editable pattern and the actual calendar side by side.

    Editing a rule changes future visits only. Frozen issued visits win their
    original keys, including legacy exact days. An inactive draft still shows
    its proposed pattern and cannot trigger issuance.
    """
    result, due = [], {}
    start = date.fromisoformat(plan["startDate"]) if plan.get("active") and plan.get("startDate") else None
    effective = (cal.parse_utc(plan["effectiveFromUtc"])
                 if plan.get("active") and plan.get("effectiveFromUtc") else None)
    for month in range(1, 13):
        for window in windows_for_month(plan, year, month):
            slot = dict(month=month, week=window.slot.ordinal)
            if day_period(plan):
                slot.update(startDate=window.start_date.isoformat(), day=cal.to_persian(window.start_date)[2])
            result.append(slot)
            if start and window.start_date < start:
                continue
            if effective and cal.utc_boundary(window.start_date) < effective:
                continue
            due[month, window.slot.ordinal] = dict(month=month, week=window.slot.ordinal,
                                                   startDate=window.start_date.isoformat(), issued=False)
    for row in issued:
        month, week = row["month"], row["week"]
        issued_on = cal.tehran_date(cal.parse_utc(row["start_utc"]))
        due[month, week] = dict(month=month, week=week, startDate=issued_on.isoformat(), issued=True)
    return result, [due[key] for key in sorted(due)]


def year_slots(plan, year):
    return year_projection(plan, year)[0]


def non_calendar_blocker_codes(template):
    from .pm_form_info import has_activities, empty_pump_roster
    return (["control-form"] if template.get("formKind")=="control" else []) + ([] if has_activities(template) else ["no-activities"]) + (["missing-group-members"] if empty_pump_roster(template) else [])


def non_calendar_blockers(template):
    labels={"control-form":"برگهٔ کنترل تحویل اسناد، فعالیت اجرایی یک دستگاه نیست.","no-activities":"برگه فعالیت اجرایی مشخصی ندارد.","missing-group-members":"فعالیت‌ها آماده؛ فهرست پمپ‌های سالن "+template.get("hall","")+" تکمیل شود."}
    return [labels[code] for code in non_calendar_blocker_codes(template)]
