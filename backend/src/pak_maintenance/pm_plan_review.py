"""Reconcile a pending schedule against a newer publication, under chief review.

The proposal stays immutable. Rebuild the comparison during the decision and
only use the reviewed versions. Never accept replacement plan data from a client.
"""
from . import pm_schedule
from .common import ApiError, loads
from .pm_form_info import member_codes

# A calendar and its exceptions, or a reference asset and its roster, must
# move together. Never splice weeks between incompatible recurrence modes.
GROUPS = {
    "calendar": ("startDate", "recurrence", "slots"),
    "supervisor": ("supervisorId",),
    "equipment": ("assetId", "groupMemberCodes"),
    "activation": ("active", "mappingConfirmed"),
}
CHANGED = "برنامه پس از ثبت درخواست تغییر کرده است. آخرین برنامه را دریافت و دوباره بررسی کنید."
UNSAFE = "اطلاعات مبنای این درخواست با برگهٔ فعلی سازگار نیست. برنامه را بررسی و درخواست تازه ثبت کنید."


def _values(plan, template):
    slots = plan.get("slots", [])
    if not isinstance(slots, list) or len(slots) > 48:
        raise ApiError(400, UNSAFE)
    pairs = set()
    for slot in slots:
        if not isinstance(slot, dict):
            raise ApiError(400, UNSAFE)
        m, w = slot.get("month"), slot.get("week")
        if type(m) is not int or type(w) is not int or not (1 <= m <= 12 and 1 <= w <= 4) or (m, w) in pairs:
            raise ApiError(400, UNSAFE)
        pairs.add((m, w))
    if any(type(plan.get(key, False)) is not bool for key in ("active", "mappingConfirmed")):
        raise ApiError(400, UNSAFE)
    return dict(startDate=plan.get("startDate"), recurrence=pm_schedule.normalize(plan.get("recurrence"), template),
                slots=[dict(month=m, week=w) for m, w in sorted(pairs)],
                supervisorId=plan.get("supervisorId") or None, assetId=plan.get("assetId") or None,
                active=plan.get("active", False), mappingConfirmed=plan.get("mappingConfirmed", False))


def plan_comparison(c, request, before, payload, *, lock=False):
    """Return None for a fresh request, an explanation or a three-way comparison otherwise."""
    row = c.one("""SELECT p.version,p.body,p.template_id,t.mapping_status,
                           t.version AS template_version,t.body AS template_body
                    FROM pm_weekly_plans p JOIN pm_templates t ON t.id=p.template_id
                    WHERE p.id=:id""" + (" FOR UPDATE OF p, t" if lock else ""), dict(id=request["entity_id"]))
    if not row:
        return dict(blockedReason="برنامهٔ این درخواست پیدا نشد. درخواست را بررسی و رد کنید.")
    base = request["base_version"]
    if row["version"] == base:
        return None
    versions = dict(currentVersion=row["version"], templateVersion=row["template_version"])
    if row["mapping_status"] == "retired":
        return dict(**versions, blockedReason="برگه بایگانی شده است. پیش از تغییر برنامه، وضعیت برگه را بررسی کنید.")
    current, template = loads(row["body"]), loads(row["template_body"])
    if before is None:
        history = c.scalar("SELECT body FROM pm_plan_revisions WHERE plan_id=:id AND revision=:rev",
                           dict(id=request["entity_id"], rev=base))
        before = loads(history) if history else None
    if (not isinstance(before, dict) or before.get("id") != request["entity_id"]
            or before.get("version") != base or base >= row["version"] or payload.get("version") != base
            or before.get("templateId") != row["template_id"]
            or any(current.get(k) != before.get(k) for k in ("specialty", "hall", "retired", "lifecycleState"))
            or payload.get("issueFromDate") is not None or not {"startDate", "slots"} <= payload.keys()):
        return dict(**versions, blockedReason=UNSAFE)
    try:
        original = _values(before, template)
        live = _values(current, template)
        offered = _values({**original, **payload}, template)
    except ApiError as exc:
        return dict(**versions, blockedReason=exc.message)
    if payload.get("groupMemberCodes") is not None:
        roster = payload["groupMemberCodes"]
        if not isinstance(roster, list) or not all(isinstance(code, str) for code in roster):
            return dict(**versions, blockedReason=UNSAFE)
        original["groupMemberCodes"] = before.get("assetCodes") or []
        live["groupMemberCodes"] = member_codes(template)
        offered["groupMemberCodes"] = [code.strip() for code in roster]

    changes, preserved, conflicts = [], [], []
    proposed = live.copy()
    for group, keys in GROUPS.items():
        incoming = any(offered.get(k) != original.get(k) for k in keys)
        published = any(live.get(k) != original.get(k) for k in keys)
        if not incoming:
            if published:
                preserved.append(group)
        elif any(offered.get(k) != live.get(k) for k in keys):
            (conflicts if published else changes).append(group)
            proposed.update({k: offered[k] for k in keys if k in offered})
    if original == offered and original != live:
        return dict(**versions, blockedReason="درخواست نسبت به برنامهٔ مبنا تغییری ندارد. برنامهٔ فعلی را بررسی کنید.")
    return dict(**versions, current=live, proposed=proposed, proposedGroups=changes,
                preservedGroups=preserved, conflicts=conflicts, alreadyApplied=not changes and not conflicts)


def reviewed_payload(review, confirmation, payload):
    """Select only stored fields the chief reviewed, preserving concurrent edits."""
    if review.get("blockedReason"):
        raise ApiError(409, review["blockedReason"])
    if not isinstance(confirmation, dict) or set(confirmation) != {"currentVersion", "templateVersion", "choices"} or any(
        type(confirmation.get(key)) is not int or confirmation[key] != review[key]
        for key in ("currentVersion", "templateVersion")
    ):
        raise ApiError(409, CHANGED)
    choices = confirmation.get("choices")
    if (not isinstance(choices, dict) or set(choices) != set(review["conflicts"])
            or any(v not in ("current", "proposed") for v in choices.values())):
        raise ApiError(400, "برای هر مورد متعارض، برنامهٔ فعلی یا پیشنهاد را انتخاب کنید.")
    selected = review["proposedGroups"] + [k for k, v in choices.items() if v == "proposed"]
    if not selected and not review["alreadyApplied"]:
        raise ApiError(400, "هیچ تغییری انتخاب نشده است. برای حفظ برنامهٔ فعلی درخواست را رد کنید.")
    values = review["proposed"].copy()
    for group, choice in choices.items():
        if choice == "current":
            values.update({k: review["current"][k] for k in GROUPS[group] if k in review["current"]})
    if "equipment" not in selected:
        values.pop("groupMemberCodes", None)
    return dict(values, version=review["currentVersion"], reason=payload["reason"])
