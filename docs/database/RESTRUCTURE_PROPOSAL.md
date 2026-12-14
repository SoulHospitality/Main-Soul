# Restructuring proposal

**Updated 14 December 2026.**
- **Built and tested:** steps 1, 2 and 9, and step 4 in corrected form. They are migrations 193 and 194 plus two small API changes, in the code repository on branch `feature/db-finance-hardening`.
- **Not yet in production:** they reach the live database only when that branch is deployed, which needs its own approval.
- **On hold:** steps 3 and 8, because they turned out not to be low-risk (see below).

Each further step still needs its own approval, a backup of the affected production rows, and a migration tested on a copy first.

## Recommendation: improve in place, do not rebuild

Rebuilding the database from scratch is not recommended:

- **It's live.** The platform runs the business every day: reservations, payments, payroll, inbox. Finance has posted to the live ledger since 25 November 2026.
- **The core is sound.** The ledger already has the properties a finance system needs:
  - double entry, balanced in the database
  - immutable posted entries, with corrections made as reversals
  - idempotent posting through an outbox
  - closed periods
  - versioned accounting policies with approvals
  - multi-currency with base amounts
  - analysis dimensions
  - an attested actor on every write
- **The cost is high.** A rebuild would have to migrate every record and every one of about 300 links, and re-test all three apps. It would also stop work while that happens.

What makes the database hard to reason about is mostly around the edges of the ledger: loose links, mixed identifiers and a very wide reservation table. The steps below address those in order of value to the finance build.

## Steps and status

| # | Change | Why it helps finance | Status |
|---|---|---|---|
| 1 | **Enforce the ledger dimension links**: `ledger_lines.unit_id → units`, `reservation_id → reservations`, `vendor_id → vendors`, `owner_id` / `employee_id → staff_users`. | Every ledger line points to a real unit, reservation, owner, employee or vendor, so subledgers and dimension reports can be trusted. | **Built (migration 193).** Added `NOT VALID`, then validated when no old row breaks it. Ledger rows are not modified. The API now refuses to delete a staff account or unit that the ledger references, with a clear message. |
| 2 | **Enforce the other finance links**: write-offs, collection actions, guest outreach and reviews → `reservations`; `vendor_invoices.expense_id → expenses`. | Receivables, write-offs and supplier bills cannot drift away from their source records. | **Built (migration 193).** On delete: write-offs block it; notes and logs go with the reservation; a supplier bill keeps existing when its expense is deleted. |
| 3 | **Exact types for rates**: change the `real` commission and rate columns (`units.company_commission_pct`, `units.company_commission_owner_pct`, `units.commission_tenant_pct`, `staff_users.sales_commission_pct` and the other staff `%` columns, `reservations.down_payment`, `staff_salary_deductions.daily_rate` / `days_factor`) to `numeric`. | Exact decimals in the database for commission maths. | **On hold.** The API returns `numeric` columns as text, not numbers, so the change touches about 50 places in the server, website and app that do arithmetic or formatting on these values. Today the values reach the code as clean decimals (12.5 stays 12.5), and commission maths runs in the server with decimal arithmetic, so the practical risk of leaving them is small. Do this together with the code changes, as a planned piece of work. |
| 4 | **Payment currency.** | Each payment's currency should be unambiguous. | **Corrected and built (migration 194).** The original idea (copy the reservation's currency onto each payment) would have been wrong: `payments.amount` is always EGP, and the engine derives USD from the reservation's exchange rate. That rule is now written on the columns in the database and in the guide. A real per-payment currency, for a USD amount received as USD, would be a separate design decision for the finance system. |
| 5 | **Give unit prices a proper unit link**: add `unit_id` (FK → `units.id`) to `unit_daily_prices`, `unit_blocked_dates` and the website tables that use `listing_wp_id`. Backfill from `units.wp_post_id` and switch the code over. | One identifier per unit everywhere, so price, revenue and unit P&L join on the same key. | Not started. Medium effort; the website pricing reads these tables. |
| 6 | **Reservation charge lines**: `reservation_charges (reservation_id, kind, amount, currency, …)` alongside the existing fee columns, written in parallel, then made the source. | The finance system reads one list of charges instead of about 20 named columns on a 106-column table. | Not started. Large; pricing, the PMS and finance code all touch these. |
| 7 | **One counterparty register**: a `parties` table (guest, owner, employee, vendor, broker, channel), used as the ledger's counterparty dimension. | Owner, vendor and employee balances and statements from one model. | Not started. Large. |
| 8 | **Retire the older finance tables.** | Fewer places to look. | **On hold. These tables are still in use:** manual journals (`financial_manual_entries`), the cash book (`cash_ledger`, written by petty-cash moves), and the HR employee list (`employees`, `salary_deductions`). Archiving them would break live screens. It needs a product decision first: which screens to retire or move to the ledger. |
| 9 | **Descriptions inside the database**: `COMMENT ON` every table and key column. | The descriptions travel with the database and show up in any SQL tool. | **Built (migration 194).** All 158 tables and views, plus key columns. |

Not recommended:

- **Converting every key to uuid, or every key to integer.** It touches nearly every table and API, and gains nothing for the finance build.
- **Changing the inbox's millisecond timestamps.** That area is outside finance.

## What would be useful to agree with the finance specialist

1. Is the ledger's dimension set enough (unit, project, reservation, owner, employee, vendor, tax code), or is a counterparty dimension (step 7) needed?
2. Should the finance system read only from `ledger_*` (posting through `ledger_events`), or also read the operational tables directly?
3. Should reservation charges move to lines (step 6) before the finance build starts, or during it?
4. Should payments carry their own currency, for USD received as USD (step 4)?
5. Which of the still-used older tables (step 8) should move into the ledger?
6. Which reports switch to the stored ledger first (`financial_settings.ledger_reports`)?
