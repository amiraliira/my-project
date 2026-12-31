"""Use the head's explicit weekly selection in PostgreSQL workflow tests."""
from pak_maintenance import pm_calendar as cal


def release_week(db, head, year, month, week, instant):
    """Release only eligible rows from one independently reviewed planning slot."""
    from pak_maintenance.pm_weekly_issue import WeeklyIssueService
    service = WeeklyIssueService(db)
    date = cal.get_week(year, month, week).start_date.isoformat()
    page = service.review(head, date, instant=instant)
    if page["startDate"] != date:
        raise AssertionError(f"Expected {date}, got {page['startDate']}")
    selected = [{"planId": item["planId"], "token": item["token"]}
                for item in page["items"] if item["canIssue"]]
    if not selected:
        return 0
    result = service.issue(head, {"date": date, "items": selected}, instant=instant)
    return result["generated"]
