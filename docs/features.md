# Feature reference

[Project start](../README.md) · [Development boundaries](development/README.md)

This guide covers PAK 2.0.0-rc.13. See [Deployment](../deploy/README.md) for installation steps.

## Work reports and grading

| Category | Use |
| --- | --- |
| PM | Preventive maintenance |
| EM | Emergency repairs and breakdown response |
| CM | Corrective maintenance for an identified equipment item |
| Project | Work performed as part of a project |
| Assigned Work (امور محوله) | Activities in a hall with no specific equipment item |

Select an existing hall for Assigned Work and a physical asset for CM. Existing projects retain the category originally recorded. In normal lists and activity details, titles, dates, categories, locations and meaningful equipment identifiers identify the work. The application uses generated report identifiers internally.

Technicians and supervisors can record their own work. A supervisor's own contribution has no self-awarded supervisor grade; the head records a grade from 0 to 9. For a technician in the supervisor's own specialty, the supervisor can record the participant-specific 0-to-3 grade. Other specialties retain their own required approval scope. Zero is a valid grade.

During review, the authorized supervisor can correct participant minutes and add, remove or adjust consumed parts, then grade and approve in one atomic operation. Real edits retain review evidence and PM correction snapshots. Unchanged specialties retain valid prior approvals; a specialty still awaiting its first approval is not silently approved. Historical returns remain readable, while the return-for-correction loop is not used for new supervisor/head decisions.

Each account's inbox shows its own final performance. Personnel-wide grading reports remain restricted to the head.

In personnel performance, use the selected month and year or the all-period view. Select a person's activity chart, then a hall to open the underlying reports. The chart uses the selected person's recorded participation time and counts each completed report once. Hall and line labels use the location recorded on the report. An account can view its own activity.

## Maintenance locations and equipment

Open **تجهیزات و شناسنامه → مدیریت محل‌ها**. Create a location and select **داخل شرکت** or **خارج شرکت**. Use **افزودن تجهیز** in that location or select the location before opening **تجهیز جدید**. A line is optional.

In **ثبت گزارش کار**, select the actual location. **امور محوله** can use a location without equipment. **پروژه** also offers a location-only option. PM, EM and CM require physical equipment. Activity and personnel reports group work by the recorded location.

Archive unused locations or equipment to remove them from new selections. Report history stays available. A location with active physical equipment can be archived after the equipment is moved or archived. An equipment record linked to an active PM schedule or OEE line requires resolving that link first.

## PM forms and responsibility

### Recover a blocked schedule

When an active plan has no eligible supervisor, the PM screen shows the number of affected plans. As technical head, open **اصلاح مسئول برنامه‌ها**, find the affected form, then choose **اصلاح مسئول برنامه**. Select the active supervisor by name, unit and personnel code. Enter a reason and confirm. For utilities, check the selected Energy supervisor against the approved assignment. A form's specialty alone does not determine its supervisor.

The new supervisor receives unissued visits when the head confirms them. Already issued tasks stay with their recorded supervisor. Review open tasks separately in **بازبینی ارجاع PM**. After a conflict refresh the plan and inspect the new version before retrying. No name-based bulk transfer occurs.

In **تنظیمات سامانه**, the interval worker status applies to legacy orders. Use **صدور هفتگی PM** to check weekly sheets and confirm delivery in the selected supervisor's inbox.

Authorized editors can change activity text and add/remove activities through the application's PM editor. A PDF export represents the current saved revision. Issued original submission evidence is preserved separately from later corrections.

Head/manager can select any eligible active supervisor for PM execution, independently of the technical form classification. Correction of untouched issued drafts is audited and clears the previous assignee. The responsible supervisor chooses a technician from the execution team. The original issued identity and completed evidence remain unchanged.

### Schedule a PM form

Open **برگه‌ها و تقویم PM**. In the annual calendar, **بر اساس برگه** shows each form once, including group forms. **بر اساس تجهیز** repeats a group form beside each linked asset. Check the hall, equipment, technical unit and period before editing. The period filter groups equivalent source labels. The actual execution rule appears separately. A check mark identifies an issued visit, a filled dot an active plan and an open circle a proposal.

Each Persian month has **four planning weeks**, starting on the first four Saturdays. Weeks run from 1 to 48 across the year. A fifth Saturday has no separate slot. For example, a six-week plan starting in week 2 uses weeks 2, 8, 14, 20, 26, 32, 38 and 44 in a full year. A visit has seven calendar days to complete, including the issue date. Late completion leaves the next visit unchanged.

Open the form's **زمان‌بندی و مسئول** tab. Verify the first visit and the preview dates before saving.

| Goal | Action |
| --- | --- |
| Follow the company calendar | In **دورهٔ انجام**, choose **دوهفته‌ای (۱۵ روزه)** or **شش‌هفته‌ای (۴۵ روزه)**. Set the first year, month and week. Source labels of 15, 30, 45, 60 and 90 days correspond to 2, 4, 6, 8 and 12 planning weeks respectively. |
| Schedule by month | Choose a monthly interval from 1 through 12 months. A seven-month cycle advances 28 planning weeks and a ten-month cycle advances 40. Both continue across years from the first scheduled week. |
| Use elapsed calendar days | Choose the 20-day or 150-day option, or select **دورهٔ سفارشی → روز تقویمی دقیق** for 10–3650 whole days. Set the first date. Exact-day cells show the day of the month. |
| Move one visit in a single Persian year | Expand **اصلاح هفته‌های انجام**. Select the year, deselect the original week and select the new one. The new visit starts on Saturday. **بازگشت به الگوی این سال** clears all exceptions for the selected year. |
| Repeat selected weeks every year | Choose **هفته‌های مشخص در تقویم**. Use **الگوی هر سال** to set the base and **فقط سال انتخابی** to change one year or schedule a one-off visit. On an exact-day rule, **انتخاب دستی هفته‌ها** switches to this mode. Review any older manual selections. The resulting spacing varies. |
| Resolve an hour-based condition | Review the condition with the technical head. Confirm calendar-only issuance explicitly if appropriate. There is no automatic engine-hour trigger. |
| Check an unresolved group | Every original member must have a valid active equipment record. Check the missing codes in the editor and verify the real equipment before making a change. The document control form is non-executable. |
| Record a lubrication result | When an original lubrication sheet has activities but no answer cells, the issued copy provides a result field for each task. Complete all results. The source document stays unchanged. |

**Existing plans.** The update preserves saved rules, including literal 15-day and 45-day intervals. To change one, choose **استفاده از دورهٔ برگه** if the suggested period is appropriate, then check the first week, future dates and annual exceptions. Exceptions take priority over the recurring pattern. Moving week one of Farvardin 1405 to week three on a ten-month plan leaves the next visits in week one of Bahman 1405 and Azar 1406.

**Optional private reference.** Under **تقویم سالانه**, open **مشاهدهٔ تقویم مرجع اکسل** and choose the approved `PM48-reference.json`. This is a snapshot of the workbook. The browser reads it locally and forgets it on leaving the PM workspace. Keep it outside GitHub and the public UI folder. Select a row to inspect the marked weeks. Yellow represents electrical work, green represents mechanical work, blue requires both teams, and ochre represents utilities. Each team retains a separate form. Repeated equipment codes can represent different periods or kinds of work.

On a linked individual inspection, open the desired team's schedule, choose the intended year and open **مقایسه با تقویم مرجع ۴۸ هفته‌ای**. Check the first visit, interval and existing exceptions before transferring a proposed rule. An irregular row, missing link, conflicting identity or existing dated override requires manual review. A file selection never submits a change. If a form has already been issued, its recorded visit stays in history.

**Optional read-only comparison.** On the reported R5/R6 server, run the following from the active backend directory using its existing protected configuration. Before installation you can copy only `tools/audit_pm48.py` from the new package into the private `PAK-data` directory and replace the script path below with `"$HOME/Desktop/PAK-data/audit_pm48.py"`. The command does not start workers or modify PostgreSQL.

```bash
cd "$HOME/Desktop/backend" &&
PAK_ENV_FILE="$HOME/Desktop/PAK-data/backend.env" "$HOME/Desktop/venv/bin/python" -B tools/audit_pm48.py --year 1405
```

Choose the requested Persian year or omit the year option for the current year in Tehran. In the private offline review page, open **مقایسه با سرور** and select the new `PM48-status-*.json` file from `~/Desktop/PAK-data`. The report compares annual patterns and lists issued visits separately. Review start dates, literal days, prior approvals and exceptions before treating a difference as a scheduling error.

1. Compare the reference row, unit, equipment code and full-year weeks with the displayed schedule. The editor requires a unique template match, matching hall, unit, code and period, and a complete regular pattern that fits evenly into 48 weeks.
2. If the values differ and **انتقال به پیش‌نویس این برگه** is available, use it to draft a recurring schedule anchored in the selected year. This affects the current draft only. Review group forms, hour-based conditions, unmatched entries and plans with annual exceptions manually.
3. Check the first visit, future dates and supervisor. Enter a reason and select **بررسی قبل از ثبت**. Save or submit for approval only after reviewing the change.

When editing an active plan, review the new schedule and reconfirm it. Verify the issuance status before saving. Only future unissued visits change. If a new date conflicts with an already issued visit in the same monthly slot, choose another first date. Earlier forms keep their original history.

### Complete a PM plan that requires review

1. As the technical head, open **برگه‌ها و تقویم PM → راه‌اندازی برنامه‌ها → برگه نیازمند تنظیم جداگانه**.
2. Select **تنظیم این برگه**. Complete the equipment or group roster, responsible supervisor and calendar schedule. Enter the reason and select **بررسی قبل از ثبت**.
3. Select **ثبت و تأیید تنظیمات**. The setup page reloads. A ready plan moves to the ready list and the review count decreases. If the plan still requires review, the page shows the remaining requirements.

Use **ذخیرهٔ پیش‌نویس** to keep an incomplete edit. Activate an inactive plan once under **راه‌اندازی برنامه‌ها**. Activation alone never sends a sheet. Only the newly confirmed ready form is preselected on return. Check your selection and the group start date before activation. First activation respects the later of the group start and the individual start. It keeps the exact-day anchor. When starting midweek, check the warning about visits that would be excluded. To include those visits, select the suggested earlier date, review the entire selection and confirm again. Earlier dates can make older visits available for review. Partial failures refresh the list and keep failed items available for correction. Keep existing active plans intact. No weekly action in setup is required.

### Review and correct utilities responsibility

1. Sign in as the technical head. Open **برگه‌ها و تقویم PM → بازبینی ارجاع PM**.
2. Under **سرپرست صحیح**, choose Mehrabi by his personnel code and Energy unit. Under **مسئول فعلی**, select Abbaspour by code to review his assignments first. Under **واحد فنی روی برگه**, select Utilities (تأسیسات). Select **بررسی ارجاع‌ها**.
3. Open **برنامه‌های آینده**. Use **بررسی اصلاح مسئول برنامه** on each reviewed plan. Enter the reason and confirm **ثبت مسئول نوبت‌های بعدی**. The action preserves the equipment, schedule, activation and existing issued forms.
4. Open **برگه‌های باز**. Use **بررسی انتقال**, enter the reason, review the named destination and confirm **ثبت انتقال مسئول**. A form with recorded work or approvals needs separate review. **سوابق بسته** retains completed and cancelled records for audit.
5. Run the review with the same Utilities filter and an empty **مسئول فعلی**. Check the remaining future and open counts. Review any remaining records and their actual state. Historical entries may still name the original supervisor.

### Create a PM form for another unit

1. Open **برگه‌ها و تقویم PM → برگهٔ جدید**. Select the hall, technical unit, period and activities. Choose **دورهٔ دیگر** for a custom interval in days (10–3650), planned weeks (1–48) or months (1–120). **ده‌ماهه** is also available directly. An eligible author can enter a new technical unit in the form.
2. Preview the form and save or submit the proposal, depending on role. The chief approves proposals that require approval.
3. Open the form's plan. Select its equipment, schedule and the active supervisor of the team that will execute it. Review the planned dates before activation.

### Release weekly PM sheets

1. Sign in as the technical head. In **نمای مدیریت** or **برگه‌ها و تقویم PM**, choose **صدور هفتگی PM → بررسی و صدور**. Opening the list is read-only. The counters refresh periodically while the page is open. Start a new review to obtain current data.
2. Check the date, team and supervisor. The last planning Saturday on or before the chosen date identifies the week. The four Saturdays of Dey 1405 are 5, 12, 19 and 26 Dey. On 2 Dey the active planning week still starts on 28 Azar. The fifth Saturday has no separate planning slot. A past week retains its original deadlines. Exact-day schedules retain their own due date and stored week key, even when they fall outside Saturday to Friday. Future visits are read-only.
3. Filter by unit, status, hall or name. Open **بررسی برگه** to inspect the applicable form. A temporary supervisor selected here affects only this occurrence. For a permanent change use **بازبینی ارجاع PM**. Correct an ineligible supervisor in setup. Resolve due visits before changing a live schedule.
4. Select individual rows or all eligible visible rows. Selections outside the current filter remain selected and are counted. Changing weeks clears the selection. Check the final list, including any temporary supervisors, then confirm. Up to 500 sheets from one week can be sent together. If the schedule changed, refresh and check it again. A repeated submission cannot issue a second copy.
5. The supervisor receives only the selected sheets. Use **هفتهٔ قبل** or select the original date for outstanding weeks. A new review never includes an unrelated backlog in the batch. Inspect the issued counter and the supervisor inbox before retrying after a connection problem.

### Find completed sheets

In **برگه‌ها و تقویم PM → برگه‌ها**, find a sheet and choose **بایگانی** on its row. The initial list includes all completed visits for that exact form across months. Separate forms on the same machine stay separate. Clearing filters preserves the selected form. Use **بازگشت به برگه‌ها** to return to the same catalogue page.

For a cross-form review open **برگه‌ها و تقویم PM → بایگانی برگه‌های انجام‌شده**. Select the Persian year and month, then **کل ماه** or a week from one through four. The planning week stays fixed when completion or approval is late. Optional work-date filters further narrow results. Clear the filters to search across months.

The technical head sees completed current revisions after final approval. The maintenance planner can also review pending and previous submission snapshots. Open **مشاهدهٔ برگه و مسیر تأیید** for the saved answers, equipment, work details and approvals. Use **چاپ همین نسخه** to print or save a PDF. Older evidence is limited to what was recorded. A blank source document cannot reconstruct lost answers.

### Check delivery and enter an inspection result

Sign in as the responsible supervisor, open the PM work list and select **در مهلت انجام**. The default pending list also includes late work. Issuance and assignment to a technician are separate.

Enter an observation or measured value for each required **نتیجهٔ بازدید** field. The text limit is 2,000 characters per result. Zero is a valid observation. The form does not require a grade from 0 to 10. Historical documents retain their original wording. Employee grading remains separate.

Original DOCX/XLSX documents are authenticated downloads from the configured private seed folder. They are not the live editable database.

## Warehouse import

XLSX import detects supported columns, preserves exact part codes including leading zeroes, and previews proposed changes. Applying a reviewed import is atomic. Prices are in rial. Importing master data does not manufacture stock movements or silently change inventory counts.

## Activity reports

Choose all activities or any of the five registration categories, a date range, and grouping by hall or line. The chart includes reports that have completed final approval and that the signed-in user can read. Hall and line are taken from the equipment's current location. Assigned Work groups by its selected hall and has no assigned line.

- **Activity count** counts each report once.
- **Work duration** adds the elapsed minutes recorded on those reports.
- **Participant time** adds each person's recorded minutes. Two people working together for 30 minutes contribute 60 person-minutes.
- **Recorded production downtime** adds valid recorded stop durations. Reports with unknown durations are indicated separately. Overlapping stops can contribute to the sum, and OEE uses its own daily sheets.

Select a bar to see reports for that group with their descriptions, participants, minutes and consumed parts. The detail list uses the same period, category and access scope as the chart.

## Substitute approval for an already submitted PM

When the original supervisor is no longer eligible, the technical head can filter issued visits by **نیازمند جانشین تأیید**. Open **تعیین جانشین تأیید**, choose an active supervisor from the performing unit, enter a reason and confirm. This applies to a submitted single-technician visit awaiting its first supervisor approval. The substitute can approve the current submission only. The original execution owner, performer and submitted answers remain unchanged. Transfer an untouched draft through the ordinary responsibility action instead.

## Optional OEE

The technical head and maintenance planner can set up machines, read the monthly downtime workbook, adjust two shift windows per machine, enter counts and stops, and export a period summary. Open the [step-by-step OEE guide](../backend/oee/README.md#4-start-the-application-and-use-oee). Only technical stoppage reduces operating time. CIP stays in the time base. New technical sheets do not require waste. Missing quality leaves full OEE unknown. The existing core 13 and OEE 1 storage contract is unchanged.

## Shared interface behavior

The management view keeps key actions and counts close together. Users can open secondary sections when they need them. The application uses bundled Persian fonts and shared 24-hour time entry. Valid inputs use `HH:mm`. Historical charts load when opened or when their filters or refresh controls change. Live work queues refresh while visible. Requests coalesce while loading and discard stale filter and session responses. Browser navigation protects unsaved OEE forms.
