# Department scorecards

The weekly department checklists (`Checklist_<Department>.xlsx`, one per department) live in Soul OS under **KPI → Department scorecards**. They sit alongside the per-person KPI targets and do not change them.

## Who can do what

| Who | Can |
|---|---|
| Admin, HR (`hr`, `hr_supervisor`) | See every scorecard and the company overview, import workbooks, choose who enters each department's numbers, mark sample checks, export |
| Staff HR added to a scorecard | See that scorecard, enter its weekly numbers, export it |
| Everyone else | Nothing |

The API is at `/api/pms/scorecards` (not under `/kpi`), so access follows HR's assignments rather than the KPI page's read/write grant. The server checks this on every request.

## Scoring (same as the workbook formulas)

- Weeks run Sunday to Saturday from the scorecard's start (W1 = Sun 3 Jan 2027 for the 2027 H1 files).
- A **month-end week** is the one holding the month's last Thursday; in March, June, September and December it is a **quarter-end week**. This reproduces row 3 of the workbooks, and the import refuses a file whose row 3 disagrees.
- An item is **due** when the week is inside its From–To weeks and its frequency matches: weekly every week, monthly in month-end weeks, quarterly in quarter-end weeks.
- A due item with a number and a target **passes** when the number meets the target in its direction (≥ or ≤, target included).
- **Section and department score** = passed weight ÷ counted weight. Items without a target (status U) are not scored but still count as missing when empty.
- **Missing** = due items with no number. **Hit rate** = weeks met ÷ due weeks with a number.
- Numbers are due by **Thursday 5 PM Cairo time**; later entries are kept and marked late.
- A department **below 70% two weeks running** is flagged for a correction plan.
- Shares are entered as fractions, as in the workbooks (0.7 = 70%).

Code: `Server/src/lib/kpiScorecard.js` (rules), `kpiScorecardImport.js` (Excel), `kpiScorecardAuto.js` (Soul OS numbers), `routes/pms/kpiScorecards.js` (API), `Client/src/admin/pages/kpi/DepartmentScorecards.jsx` (page). Migrations `192_kpi_department_scorecards.sql` and `199_kpi_scorecard_item_steps.sql` (targets by week).

## Import

HR uploads one or more workbooks with **Import checklists**. Each file creates or updates the scorecard with the same department name. Items are matched by their `#`; re-importing updates targets and keeps entered numbers. Items removed from the file are deleted if they have no numbers, otherwise hidden. Weekly numbers typed into the Excel file are not imported. Password- or label-protected files must be saved unprotected first.

## Targets that step up by week (Phase 2)

An item can have **steps**: each step has its own weeks, target and weight (`kpi_scorecard_items.steps`, a JSON list; NULL = one target for all the item's weeks). In a given week the item uses the step that covers it; weeks between steps are not due. Scores, hit rates, pass/fail colours, the hourly job and HR's oversight all use the step for that week.

**Merging repeated rows.** The workbooks list some items several times only to change the target (for example platform booking value 150K → 300K → 700K). Rows are the same item when they share section, direction and frequency, their weeks don't overlap, and their text is the same once notes in brackets are ignored, or one text starts with the other as whole words (at least three). The lowest-numbered row is kept with all the steps; the others are removed (hidden instead if both rows had a number for the same week). Weekly numbers move onto the kept item.

- **On import**, repeated rows are merged automatically. In the current 13 workbooks, 29 rows become 14 items (238 → 223).
- **Scorecards imported before Phase 2** keep their separate rows until HR presses **Merge them** in *Edit items* (the banner lists the rows), or imports the file again. Re-importing replaces PMS edits, so the button is the way to keep them.
- Each merge is written to the audit log (`KPI_SCORECARD_ITEMS_MERGE`, or inside `KPI_SCORECARD_IMPORT`) with the old rows and their weekly numbers, so it can be traced and undone by hand.
- **Edit items** has a *Target by week* editor (*Step up the target over the weeks*, *Add a step*); removing steps back to one returns the item to a single target.
- **Export** writes one row per step with the same `#`; the import reads a repeated `#` of the same item as its steps.

Only one measure is used by two departments (double bookings: Reservations and Technology). Both items are calculated automatically from the same source since Phase 1, so nothing more was needed there.

## One list of measures, My day and reminders (Phase 3)

- **Shared measures** (`Server/src/lib/kpiMeasures.js`): one definition for measures that record who did the work: owner leads added (`acquisition_leads.created_by`), units signed (`units.created_by_staff`, rental units, by area) and unit inspections approved (`unit_inspections.assigned_to`, by area).
  - Personal KPIs can use **Owner leads added** and **Unit inspections approved** (migration `200_kpi_shared_measures.sql` widens the allowed KPI types).
  - A checklist item backed by one of these measures shows **By person: …** for the week. The department number is the sum over everyone, so personal KPIs add up into it.
- **My day** (web KPI page) lists the department checklists the person is assigned to: this week's score, how many numbers are missing, and a tap opens the checklist. It shows even for people with no personal KPIs.
- **Reminders** (`lib/kpiScorecardReminders.js`, scheduled in `jobs/kpiScorecardAutoSync.js`, Cairo time):
  - **Wednesday 12:00:** everyone assigned to a checklist with numbers still missing for the week gets a notification in the PMS and on the staff app (once per day per checklist).
  - **Sunday 09:00:** the CEO (admin) and HR get last week's summary: average score, departments below 70%, missing numbers, and the 3 weakest items (missed last week, lowest hit rate).
  - The notification opens `/admin/kpi?tab=scorecards&open=<id>`.
- **Not built:** the monthly variable-pay sheet (60% checklist + 40% KPIs) waits for HR to approve the policy. The mobile app has no KPI screens; the reminders reach phones as notifications.

## Numbers Soul OS suggests

Since Phase 1 (December 2026) Soul OS **saves** these numbers itself: a job (`jobs/kpiScorecardAutoSync.js`) runs one minute after the server starts and then every hour at minute 20 (Cairo time), for the current and the previous week. Rules:

- A number someone typed is never overwritten; the Soul OS number is kept beside it (`auto_value`) so HR can compare.
- A saved Soul OS number (`source = 'auto'`, no `entered_by`) is never late and is not offered for an HR check.
- If a feature has no data at all (for example nobody uses guest reviews yet), the item stays blank for the head to fill in rather than showing 0.
- If the underlying data disappears, the Soul OS row is removed.
- Items get their measure from their wording on import or on the first job run (`detectAutoSource`); items that already have one keep it.

The table below lists the original measures; the measures added in Phase 1 follow it.

| Department | Item | Soul OS number |
|---|---|---|
| Reservations | Platform + website share of new booking value | Value of new bookings from Airbnb, Booking.com and the website ÷ all new bookings |
| Reservations | Platform + website booking value | Value of those bookings |
| Reservations | 30-day occupancy, El Gouna / Ain Sokhna | Guest nights booked in the 30 days after the week's Thursday ÷ (published rental units in the area × 30 − owner-stay nights) |
| Reservations, Technology | Double bookings | Overlapping non-cancelled stays on one unit, counted in the week the later one was created |
| Reservations | Bookings with the channel recorded | Share of new bookings whose source is a real channel (not empty, "Manual" or "Excel") |
| Sales | Broker bookings | New bookings with source "Broker" or a broker name |
| Sales | Sales booking value | Value of new bookings from every channel other than Airbnb, Booking.com and the website |
| Sales | Repeat-guest bookings | New bookings whose guest phone (last 10 digits) appears on an earlier booking |
| Finance | Guests checked in without full payment | Check-ins in the week (up to today) where the amount paid is below the total and the booking is not marked paid |

"New bookings" means created in the week (Cairo time), not cancelled, and not owner stays. Channels use the same mapping as the channel revenue report (`lib/bookingSources.js`).

### Measures added in Phase 1 (`lib/kpiScorecardAutoExtra.js`)

| Measure | Soul OS number |
|---|---|
| Owner leads | New owner leads added in the week |
| Units signed (Galala, New Cairo, El Gouna, North Coast) | Rental units added by staff in the week, or since week 1 for "cumulative" items (same rule as the personal KPI) |
| Owner messages within 48 h (all, North Coast, Sokhna/Gouna/Cairo) | Share of owner messages opened in the week and resolved within 48 hours |
| Units approved (two areas) | Unit inspections approved in the week |
| Check-ins to unapproved units (two areas) | Guests checked in to a unit whose inspection is not approved |
| Guest rating (two areas) | Average guest rating given in the week, out of 5 |
| Guest balances overdue | Unpaid balance after check-out ÷ value of those stays, last 90 days |
| Deposits refunded within 7 days | Share of security deposits refunded within 7 days of check-out |
| Cash forecast updated | 1 if updated in the week |
| Checklists on time (HR) | Share of department checklists complete by Thursday 5 PM |
| Sample checks / wrong numbers (HR) | Numbers HR checked, and numbers HR marked wrong |
| CVs screened | Applications accepted or rejected by HR in the week |
| Candidate source recorded | Share of new applications with a source channel (or headhunted) |
| Inquiries from ads | New inbox chats that came from an ad |
| First reply time | Median first reply in the inbox, in working minutes |
| WhatsApp replies within 5 minutes | Share of WhatsApp chats first answered within 5 working minutes |
| New listings (all, North Coast) | Units linked to a booking channel in the week |
| Active brokers | Brokers with a booking in the 30 days to the end of the week |
| Bookings without deposit | New bookings older than 24 hours with less than 50% paid |
| Channel and broker recorded | Share of new bookings with the channel, and the broker name for broker bookings |

Areas are matched on the unit's area, city, project, compound and destination; North Coast wins when several match. With the current workbooks, 55 items have a Soul OS measure (17 before Phase 1).

## Done / Not done items

An item whose definition starts with `1 =`, with target 1 and direction `>=`, is a yes/no item. The entry screen shows a one-tap **Done / Not done** switch instead of a number box; it saves 1 or 0. There are 35 such items in the current workbooks.

## Not included yet

- The mobile app (website first).
- Pay: the 60% checklist / 40% KPI variable-pay formula is not calculated.
- `Reservation Checklist.xlsx` (protected; needs an unprotected copy).

## English text and the one-time merge (2026-12-16)

- The checklist workbooks are in Arabic. `Server/src/lib/kpiScorecardEnglish.json` maps every Arabic label, definition, data source and basis note in them (550 texts) to English. Only exact matches are translated, so text typed in Soul OS is never changed.
- Imports translate known Arabic text on the way in, so re-importing the Arabic workbooks keeps the scorecards in English.
- Auto numbers still attach to English labels: `detectAutoSource` falls back to the Arabic text a label was translated from.
- One-time start-up job `src/jobs/scorecardEnglish.js` (`one_time_jobs` name `scorecard_merge_translate_2026_12_16`): for every scorecard it merges repeated rows (same as "Merge them") and translates the items. Its result (merged groups, translated items, items still in Arabic) is in `one_time_jobs.result`.
- Backups: migration 201 copies all items and weekly numbers to `backup_20261216_scorecard_items` / `_entries`; the audit log keeps each old row (`KPI_SCORECARD_ITEMS_MERGE`) and the Arabic text (`KPI_SCORECARD_ITEMS_TRANSLATE`).
- `normalizeItem` and `mergeRepeatedInCard` moved to `src/lib/kpiScorecardMerge.js`.
