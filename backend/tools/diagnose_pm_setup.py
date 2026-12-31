"""List PM setup blockers using the installed application's read-only PostgreSQL checks."""
import argparse
from collections import defaultdict
from contextlib import nullcontext
from datetime import datetime, timezone
import json
from pathlib import Path
import re
import sys


class _Snapshot:
    """Keep the /pm/setup checks and supplemental evidence on one read-only snapshot."""

    def __init__(self, connection):
        self.connection = connection

    def transaction(self, *, write):
        if write is not False:
            raise RuntimeError("The diagnostic accepts read-only queries only")
        return nullcontext(self.connection)


def _code_key(value):
    from pak_maintenance.pm_form_info import normalize_search
    return re.sub(r"(?<=\d)-+(?=\d)", "-", normalize_search(value))


def _details(item, template, assets, similar):
    from pak_maintenance import pm_form_info as info
    from pak_maintenance.pm_service import declared_group_members

    declared = declared_group_members(template)
    codes = declared if declared is not None else info.member_codes(template)
    # A confirmed single-device sheet may explicitly use a replacement asset.
    if declared is None and item["mappingConfirmed"]:
        codes = []
    missing = [code for code in codes if code not in assets]
    archived = [code for code in codes if code in assets and not assets[code]]
    hints = {code: similar[_code_key(code)] for code in missing if _code_key(code) in similar}
    actions = []
    if template.get("formKind") == "control":
        actions.append("این فرم برای کنترل اسناد است. آن را به‌عنوان کار تجهیز فعال نکنید.")
    else:
        if info.empty_pump_roster(template):
            actions.append("در «زمان‌بندی و مسئول» پمپ‌های واقعی همان سالن را به فهرست اضافه کنید.")
        if not info.has_activities(template):
            actions.append("اصل برگه و ردیف‌های فعالیت اجرایی را پیش از زمان‌بندی بررسی کنید.")
        if archived:
            actions.append("وضعیت تجهیزات بایگانی‌شده را در شناسنامه بررسی کنید.")
        if missing or archived:
            if declared is not None:
                actions.append("همهٔ اعضای گروه باید در شناسنامه فعال باشند. فقط انتخاب تجهیز مرجع کافی نیست.")
            else:
                actions.append("پس از بررسی نام، سالن و کد، تجهیز واقعی را در «زمان‌بندی و مسئول» انتخاب کنید.")
        if hints:
            actions.append("کد مشابه فقط برای بررسی است. پیش از تأیید، از ثبت تجهیز تکراری خودداری کنید.")
        if not item["supervisorName"]:
            actions.append("سرپرست فعال با تیم مشخص انتخاب کنید.")
        if not item["slots"] and item["recurrence"]["mode"] == "annual-slots" and not any(
                entry["selected"] for entry in item["recurrence"].get("overrides", ())):
            actions.append("هفته‌های اجرا یا دورهٔ تکرار را تعیین کنید.")
        if not item["mappingConfirmed"]:
            actions.append("رئیس فنی پس از بررسی تطبیق، تنظیمات را تأیید کند.")
    return dict(blockedReasons=item["blockedReasons"], actions=actions,
                missingCodes=missing, archivedCodes=archived, possibleMatches=hints)


def diagnose(database, scheduling_enabled, *, periods=False, instant=None):
    from pak_maintenance.pm_form_info import period
    from pak_maintenance.pm_schedule import rule_weeks
    from pak_maintenance.pm_service import parse
    from pak_maintenance.pm_setup import PmSetupService

    if database.config.provider != "postgresql":
        raise ValueError("This diagnostic requires PostgreSQL")
    database.verify_schema()
    with database.transaction(write=False) as connection:
        setup = PmSetupService(_Snapshot(connection), None, {"scheduling_enabled": scheduling_enabled})
        state = setup.build(instant or datetime.now(timezone.utc))
        report = dict(readOnly=True, today=state["today"], workerEnabled=state["workerEnabled"],
                      summary=state["summary"], blocked=[])
        if periods:
            report["periodReview"] = []
        targets = [item for item in state["items"] if periods or not item["ready"]]
        if not targets:
            return report
        assets = {}
        similar = defaultdict(list)
        for row in connection.query("SELECT code,active FROM assets ORDER BY code"):
            code = row["code"]
            assets[code] = bool(row["active"])
            if assets[code]:
                similar[_code_key(code)].append(code)
        # Fetch only selected sheets, in bounded batches. No source documents are exported.
        for start in range(0, len(targets), 40):
            batch = targets[start:start + 40]
            templates = {row["id"]: parse(row["body"]) for row in connection.query(
                "SELECT id,body FROM pm_templates WHERE id=ANY(:ids)",
                {"ids": [item["templateId"] for item in batch]})}
            for item in batch:
                template = templates[item["templateId"]]
                ref = {key: item[key] for key in ("planId", "templateId", "title", "hall", "specialty", "active")}
                if not item["ready"]:
                    report["blocked"].append({**ref, **_details(item, template, assets, similar)})
                if periods:
                    source, rule = period(template), item["recurrence"]
                    days, weeks = source.interval_days, source.interval_weeks
                    same = (rule_weeks(rule) == weeks if weeks is not None else
                            rule.get("unit") == "day" and rule.get("interval") == days)
                    if days and not same:
                        report["periodReview"].append(dict(**ref, sourceDays=days, companyWeeks=weeks,
                            currentUnit=rule.get("unit", "annual-slots"), currentInterval=rule.get("interval")))
        return report


def show(report):
    counts = report["summary"]
    print(f"بررسی فقط‌خواندنی PM | کل {counts['total']} | فعال {counts['active']} | "
          f"آمادهٔ راه‌اندازی {counts['ready']} | نیازمند تنظیم {counts['needsReview']} | "
          f"صادرشده {counts['issued']}")
    if not report["workerEnabled"]:
        print("صدور برگه‌های هفتگی با تأیید رئیس در «صدور هفتگی PM» انجام می‌شود.")
    for row in report["blocked"]:
        print(f"\n{row['title']} | {row['hall']} | {row['specialty']} | {row['planId']}")
        for reason in row["blockedReasons"]:
            print("  •", reason)
        for code in row["missingCodes"]:
            print("  کد موجود نیست", code)
            if code in row["possibleMatches"]:
                print("  کد مشابه برای بررسی", "، ".join(row["possibleMatches"][code]))
        for code in row["archivedCodes"]:
            print("  کد بایگانی شده", code)
        for action in row["actions"]:
            print("  ←", action)
    if "periodReview" in report:
        print(f"\nمقایسهٔ عنوان روزانهٔ برگه با دورهٔ کاری ۴۸ هفته‌ای ({len(report['periodReview'])} برگه برای بررسی)")
        print("این تفاوت لزوماً مانع فعال‌سازی نیست. تصمیم قبلی رئیس و شرط ساعت کارکرد را بررسی کنید.")
        for row in report["periodReview"]:
            unit = {"week": "هفته", "month": "ماه", "day": "روز"}.get(row["currentUnit"])
            rule = f"{row['currentInterval']} {unit}" if unit else "هفته‌های تقویم سالانه"
            alias = f" ({row['companyWeeks']} هفتهٔ کاری)" if row.get("companyWeeks") else " (روز دقیق)"
            print(f"  {row['title']} | {row['hall']} | {row['planId']} | منبع {row['sourceDays']} روز{alias} | تنظیم فعلی {rule}")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--json", action="store_true", help="Print structured output")
    parser.add_argument("--periods", action="store_true", help="Also list differences from declared day intervals")
    args = parser.parse_args(argv)
    sys.path.insert(0, str(Path(__file__).absolute().parents[1]))
    try:
        from app.settings import load_config
        from pak_maintenance.database import Database
        config = load_config()
        report = diagnose(Database(config.database), config.scheduling_enabled, periods=args.periods)
    except Exception:
        print("بررسی انجام نشد. تنظیمات، اتصال و دسترسی را با tools/check_installation.py --config "
              "و tools/check_database.py بررسی کنید. اطلاعات اتصال چاپ نشد.", file=sys.stderr)
        return 1
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        show(report)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
