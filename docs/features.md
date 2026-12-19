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

The new supervisor receives unissued visits when issuance next runs. Already issued tasks stay with their recorded supervisor. Review open tasks separately in **بازبینی ارجاع PM**. After a conflict refresh the plan and inspect the new version before retrying. No name-based bulk transfer occurs.

In **تنظیمات سامانه**, check **صدور خودکار PM** and **آخرین بررسی موفق PM**. These fields describe this running worker. A successful scan can issue zero visits. Confirm delivery in the recipient's inbox. A disabled worker stays disabled until the operator explicitly enables scheduling. An invalid legacy interval plan remains visible for review and will not hold up unrelated valid visits.

Authorized editors can change activity text and add/remove activities through the application's PM editor. A PDF export represents the current saved revision. Issued original submission evidence is preserved separately from later corrections.

Head/manager can select any eligible active supervisor for PM execution, independently of the technical form classification. Correction of untouched issued drafts is audited and clears the previous assignee. The responsible supervisor chooses a technician from the execution team. The original issued identity and completed evidence remain unchanged.

### Schedule a PM form

Open **برگه‌ها و تقویم PM**. The period filter uses the original form declaration. The execution rule is shown separately. Select **تنظیم برنامه** or open the form through **راه‌اندازی برنامه‌ها**. Use **زمان‌بندی و مسئول**.

| Goal | Action |
| --- | --- |
| Repeat every 15 or 45 days | In **دورهٔ انجام**, select **هر ۱۵ روز** or **هر ۴۵ روز**. Set **تاریخ اولین نوبت** and check the dates. **استفاده از دورهٔ برگه** copies a supported source period into the editor. |
| Another exact interval | Select **دورهٔ دیگر**, choose **روز**, and set 10–3650 whole days. The source also contains 20-day and 150-day forms. |
| Move one visit in a single Persian year | For day, week or month rules, expand **اصلاح هفته‌های انجام در یک سال**. Choose the year. Deselect the original week and select the new one. An outline marks each change. **بازگشت به الگوی این سال** clears the exceptions for this year. |
| Repeat selected weeks every year | Choose **هفته‌های مشخص در تقویم**. Use **الگوی هر سال** to set the base and **فقط سال انتخابی** to change one year or schedule a one-off visit. On an exact-day rule, **انتخاب دستی هفته‌ها** switches to this mode. Review any older manual selections. The resulting spacing varies. |
| Resolve an hour-based condition | Review the condition with the technical head. Confirm calendar-only issuance explicitly if appropriate. There is no automatic engine-hour trigger. |
| Check an unresolved group | Every original member must have a valid active equipment record. Check the missing codes in the editor and verify the real equipment before making a change. The document control form is non-executable. |
| Record a lubrication result | When an original lubrication sheet has activities but no answer cells, the issued copy provides a result field for each task. Complete all results. The source document stays unchanged. |

For a 15-day cycle starting on **1 Farvardin**, the next dates are **16 Farvardin**, **31 Farvardin**, then **15 Ordibehesht**. For 45 days, the second date is **15 Ordibehesht**. Exact intervals follow the Tehran calendar across month and year boundaries. Each visit has seven calendar days to complete it, counting the issue date. Late completion does not shift the next visit. Numbers in the annual grid denote exact days of the month. Weekly plans retain four Saturday-to-Friday windows per Persian month. Manual weeks cannot guarantee exact day intervals.

A manual addition starts on the selected Saturday. Removing one original day visit and selecting a different week moves that visit only. The next unedited visit keeps the original interval. The daily calendar shows actual days of the month. For example, on a ten-month plan anchored to week one of Farvardin 1405, moving that visit to week three leaves the next two in week one of Bahman 1405 and Azar 1406.

The company calendar has four scheduled Saturday starts per Persian month. An interval of two planned weeks advances two positions in this calendar. A fifth Saturday has no separate weekly slot. Choose **۱۴ روز** in the day unit if a constant fourteen-day interval is required.

When editing an active plan, review the new schedule and reconfirm it. Verify the issuance status before saving. Only future unissued visits change. If a new date conflicts with an already issued visit in the same monthly slot, choose another first date. Earlier forms keep their original history.

### Complete a PM plan that requires review

1. As the technical head, open **برگه‌ها و تقویم PM → راه‌اندازی برنامه‌ها → برگه نیازمند تنظیم جداگانه**.
2. Select **تنظیم این برگه**. Complete the equipment or group roster, responsible supervisor and calendar schedule. Enter the reason and select **بررسی قبل از ثبت**.
3. Select **ثبت و تأیید تنظیمات**. The setup page reloads. A ready plan moves to the ready list and the review count decreases. If the plan still requires review, the page shows the remaining requirements.

Use **ذخیرهٔ پیش‌نویس** to keep an incomplete edit. Issuing forms is a separate action under **راه‌اندازی برنامه‌ها**. Only the newly confirmed ready form is preselected on return. Check your selection and the group start date before activation. First activation respects the later of the group start and the individual start. It keeps the exact-day anchor. When starting midweek, check the warning about visits that would be excluded. To include those visits, select the suggested earlier date, review the entire selection and confirm again. Earlier dates can create overdue work. Partial failures refresh the list and keep failed items available for correction. The settings file must enable scheduling for future automatic issuance.

### Review and correct utilities responsibility

1. Sign in as the technical head. Open **برگه‌ها و تقویم PM → بازبینی ارجاع PM**.
2. Under **سرپرست صحیح**, choose Mehrabi by his personnel code and Energy unit. Under **مسئول فعلی**, select Abbaspour by code to review his assignments first. Under **واحد فنی روی برگه**, select Utilities (تأسیسات). Select **بررسی ارجاع‌ها**.
3. Open **برنامه‌های آینده**. Use **بررسی اصلاح مسئول برنامه** on each reviewed plan. Enter the reason and confirm **ثبت مسئول نوبت‌های بعدی**. The action preserves the equipment, schedule, activation and existing issued forms.
4. Open **برگه‌های باز**. Use **بررسی انتقال**, enter the reason, review the named destination and confirm **ثبت انتقال مسئول**. A form with recorded work or approvals needs separate review. **سوابق بسته** retains completed and cancelled records for audit.
5. Run the review with the same Utilities filter and an empty **مسئول فعلی**. Check the remaining future and open counts. Review any remaining records and their actual state. Historical entries may still name the original supervisor.

### Create a PM form for another unit

1. Open **برگه‌ها و تقویم PM → برگهٔ جدید**. Select the hall, technical unit, period and activities. Choose **دورهٔ دیگر** for a custom interval in days (10–3650), planned weeks (1–48) or months (1–120). **ده‌ماهه** is also available directly. An eligible author can enter a new technical unit in the form.
2. Preview the form and save or submit the proposal, depending on role. The chief approves proposals that require approval.
3. Open the form's plan. Select its equipment, schedule and the active supervisor of the team that will execute it. Review the issuance preview before activation.

### Check delivery and enter an inspection result

For an active, confirmed and eligible plan, the running scheduler checks for new visits at midnight in Tehran and retries on subsequent passes. A weekly visit is due at the start of its selected Saturday. Exact-day visits use their actual dates. Sign in as the responsible supervisor, open the PM work list and select **در مهلت انجام**. The default pending list also includes late work. Issuance and assignment to a technician are separate.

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

## Optional OEE

OEE is module version 1 on the core schema-13 application. Activation is an explicit database operation, not a configuration toggle or PM scheduling change. The agreed availability loss is technical stoppage; CIP remains part of operating time. Actual line configuration and production figures are entered by the authorized users after activation. See the [OEE guide](../backend/oee/README.md).

## Shared interface behavior

The management view keeps key actions and counts close together. Users can open secondary sections when they need them. The application uses bundled Persian fonts and shared 24-hour time entry. Valid inputs use `HH:mm`. Historical charts load when opened or when their filters or refresh controls change. Live work queues refresh while visible. Requests coalesce while loading and discard stale filter and session responses. Browser navigation protects unsaved OEE forms.
