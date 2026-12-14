# Soul Hospitality database: guide for the finance system

This guide explains how the database is organised, how records are identified and linked, and how money moves from a guest stay to the general ledger. The column-by-column detail is in `DATA_DICTIONARY.md`; the drawings are in `diagrams/`.

The schema was built from the 194 migration files that create the production database, applied in order to an empty PostgreSQL 17 database. It shows the structure only and contains no data.

**Updated 14 December 2026** after migrations 193 and 194:
- 10 links that existed only in meaning are now enforced by the database (section 5).
- Every table, and the key columns, carries its description inside the database (`COMMENT ON`), so it shows up in any SQL tool.

## 1. The system in one paragraph

Soul Hospitality manages holiday apartments for owners. One Express API (Node.js) on Railway serves the public website, the staff back office (the PMS) and the mobile app. All three use a single PostgreSQL database hosted on Supabase. Nothing reads or writes the database except the API. Row-level security is on with no policies, so no direct client access is possible. Every business rule, including prices, payments and postings, runs in the API.

## 2. Size and shape

| | |
|---|---|
| Tables | 156, plus 2 views |
| Columns | 1,917 |
| Foreign keys (enforced links) | 295, of which 171 point to `staff_users` (mostly "who created / approved this") |
| Links that exist in meaning but are not enforced | 22 (listed in section 5) |
| Descriptions stored in the database | all 158 tables and views, plus key columns |
| Check constraints | 200 (allowed values for statuses, kinds and sign rules) |
| Enumerated types | none; statuses are text with CHECK constraints |

The tables fall into 11 areas (`diagrams/00-overview.png`):

| Area | Tables | What it holds |
|---|---|---|
| Finance: general ledger | 10 | The double-entry ledger (accounts, entries, lines, events, periods, policies, controls) |
| Finance: operations and subledgers | 32 | Payments, expenses, vendor bills, petty cash, owner settlements and payouts, receivables, cash planning, older finance tables |
| Reservations and guest stays (PMS) | 13 | Staff-side reservations and their operations |
| Units, projects and pricing | 10 | The properties, projects, nightly prices, offers, promo codes |
| Channel manager | 5 | Booking-channel connections and mappings |
| Website guests and bookings | 15 | Guest accounts, website enquiries and bookings, card checkout |
| Owners and unit acquisition | 6 | Owner–unit ownership, owner threads, the signing pipeline |
| Inbox, leads and chatbot | 26 | Customer messaging and sales leads |
| Staff, HR and payroll | 24 | Staff accounts, attendance, requests, deductions, payroll |
| KPIs and scorecards | 10 | Targets, checklists, weekly scorecards |
| System, site and audit | 7 | Settings, audit log, documents, notifications |

## 3. How records are identified (keys and UUIDs)

There is no single identifier convention; it depends on when and where a table was created:

| Key type | Used by | Notes |
|---|---|---|
| `integer` auto-number | 107 tables, including `reservations`, `payments`, `expenses`, `vendors`, `vendor_invoices`, `petty_cash`, `staff_users`, all inbox and HR tables | The PMS and back-office tables |
| `uuid` | 17 tables, including `units`, `bookings`, `profiles`, `inquiries`, `channel_*`, `location_projects` | Tables from the website side and from Supabase's guest auth |
| `bigint` auto-number | 10 tables: all `ledger_*` tables, plus the high-volume logs | |
| Natural text code | `ledger_accounts.code`, `financial_custom_accounts.code`, `ledger_periods.period` (`YYYY-MM`), `ledger_policies.version`, settings keys, lookup keys (`inbox_lead_stages.key`) | |
| Composite | 9 link tables (e.g. `kpi_scorecard_entries (item_id, week)`) | |

Things that matter for finance:

- **A unit has two identifiers.** `units.id` is a uuid. `units.wp_post_id` is the id from the old WordPress website. Nightly prices (`unit_daily_prices`), blocked dates and website listings (`bookings.listing_wp_id`, `inquiries.listing_wp_id`) still use `wp_post_id`.
- **A stay can have two records.** A website booking (`bookings`, uuid) and a PMS reservation (`reservations`, integer). `reservations.booking_id` points to the booking when the stay came from the website. Payments can point to either one (`payments.reservation_id`, `payments.booking_id`). The PMS reservation is the record finance works from.
- **People are in different tables.**
  - Staff and owners are both in `staff_users`; owners have `role = 'owner'`.
  - Guests are in `profiles` (uuid).
  - Inbox customers are in `inbox_customers`.
  - Suppliers are in `vendors`.
  - There is also an older `employees` table.
  - There is no single "party" or "counterparty" table.

## 4. How money flows

`diagrams/01-finance-spine.png` draws this path.

```
units ──< reservations ──< payments                (guest money in / refunds out)
  │            │  └──< reservation_cancel_requests (cancellation + refund approval)
  │            └── bookings (website booking, optional)
  ├──< expenses, vendor_invoices ──< payment_run_items >── payment_runs
  ├──< petty_cash (per petty_cash_accounts box)
  └──< owner_units >── staff_users (owner) ──< owner_settlements ──< owner_payout_requests
staff_users ──< staff_salary_deductions / staff_salary_bonuses / staff_payroll_entries / staff_loan_requests
                                   │
                    finance engine (Server/src/lib/finance/ledgerEngine.js)
                                   │  builds balanced journal entries from these records
                                   ▼
          ledger_events (outbox, idempotent)  →  ledger_entries  ──<  ledger_lines  >──  ledger_accounts
```

### 4.1 Where the figures come from

- The reservation carries its own price build-up as columns, not as charge lines:
  - prices and fees: `price_per_night`, `nights`, `total_amount`, `housekeeping_fees`, `utilities_amount`, `beach_access_fees`, `service_fees`
  - insurance deposit: `insurance`
  - broker: `broker_total`
  - channel commission: `channel_commission_amount`
  - amounts the owner collected: `owner_collected_amount`
  - money operations collected: `ops_money_collected_amount`
  - insurance refund and damage
  - write-offs: `written_off_amount`
  - currency and rate: `currency`, `exchange_rate`
- Commission splits (company, owner, agent) are frozen when a reservation is confirmed, in `reservations.commission_snapshot` (JSON). Corrections go to `reservation_commission_corrections`.
- `payments` stores the amount, date, method, `bank_account` and `treasury_account_code`, an approval, a finance review, and `kind` (payment or refund).
- **`payments.amount` is always in EGP**, the book currency, even for USD reservations. The finance engine posts it as EGP. For cash received in dollars it works out the dollar figure as `amount ÷ reservations.exchange_rate` and books it to the Cash USD account. `reservations.currency` is the currency the guest was quoted in. This is recorded on the columns themselves (migration 194).
- Unit rates are set as **commission percentages** on the unit (`units.company_commission_pct` and related columns), and sales commission is set per staff member (`staff_users.sales_commission_pct`).

### 4.2 The ledger

| Table | Role |
|---|---|
| `ledger_accounts` | Chart of accounts: `code` (PK), `account_type`, `normal_balance`, optional `parent_code` tree, optional `currency` |
| `ledger_events` | Outbox. One row per business event, with `source_type`, `source_id`, `source_version` and a unique `idempotency_key` |
| `ledger_entries` | Entry header: number, transaction and posting date, `period` (`YYYY-MM`), source, origin (`system`, `manual`, `migrated`, `adjustment`, `reversal`), status (`posted`, `reversed`), reversal and replacement links, `policy_version` |
| `ledger_lines` | One-sided debit or credit lines in transaction currency plus `fx_rate` and base-currency (EGP) amounts, `numeric(19,4)`, with dimensions `unit_id`, `project`, `reservation_id`, `owner_id`, `employee_id`, `vendor_id`, `tax_code` |
| `ledger_periods` | Open/closed months with reasons for closing and reopening |
| `ledger_policies` | Versioned accounting policies (revenue presentation, VAT base) with approvals |

Guarantees enforced inside the database by triggers and constraints:

- Every entry balances (`ledger_entry_balance_check`).
- Posted entries and lines cannot be updated or deleted (`*_guard` triggers). A correction is a reversal entry (`reverses_id`), checked by `ledger_reversal_mirror_check`.
- Each line is one-sided and non-negative, and its FX rate is above 0.
- `period` must match `transaction_date`.
- Manual, adjustment and reversal entries must record who created them.
- Writes must come from an attested staff identity (`ledger_identity_keys`, `ledger_*_insert_guard`).
- Every control change is logged append-only (`ledger_control_log`).

Entry `source_type` values are the engine's entry types: `booking`, `collection`, `refund`, `cancellation`, `revenue_deferral`, `revenue_recognition`, `deposit_reclass`, `insurance_refund`, `gateway_settle`, `agent_commission`, `owner_payout`, `owner_holdback`, `expense`, `expense_accrual`, `expense_payment`, `vendor_bill`, `vendor_payment`, `petty_cash`, `recurring_accrual`, `recurring_payment`, `housekeeping_order`, `write_off`, `credit_loss_provision`, `opening_balance` and `period_close`.

**Which source the reports read.** The setting `financial_settings.ledger_reports` decides this. With `'engine'` (the default), statements are recomputed from the operational tables. With `'ledger'`, they are read from `ledger_lines`. Both sources use the same statement builder so they can be compared line for line. Check the production value before relying on either.

**Finance tables from before the ledger.** Some of these are still in daily use:

| Table | Status |
|---|---|
| `financial_manual_entries` | **In use.** Manual journal entries made in the Financial System; the finance engine includes them |
| `cash_ledger` | **In use.** Company cash book, written when petty cash is moved to expenses and paid by the company, and read by the cash-flow screen |
| `employees`, `salary_deductions` | **In use.** A separate employee list and its deductions (HR endpoints), from before `staff_users` carried salaries |
| `commissions` | Older per-reservation commission rows; still moved when a reservation is transferred. Current splits are in `reservations.commission_snapshot` |
| `financial_posted_entries`, `financial_period_closes` | History: months frozen under the engine before the ledger |
| `financial_custom_accounts` | Extra accounts added to the engine's chart of accounts |

## 5. Links the database does not enforce

### 5.1 Enforced since migration 193

| Link | If the referenced record is deleted |
|---|---|
| `ledger_lines.unit_id → units` | Refused: ledger rows are immutable, so the unit is kept |
| `ledger_lines.reservation_id → reservations` | Refused |
| `ledger_lines.owner_id → staff_users` | Refused |
| `ledger_lines.employee_id → staff_users` | Refused |
| `ledger_lines.vendor_id → vendors` | Refused |
| `ar_write_offs.reservation_id → reservations` | Refused: a write-off is finance history |
| `ar_collection_actions.reservation_id → reservations` | Deleted with it (follow-up notes) |
| `guest_outreach.reservation_id → reservations` | Deleted with it (message log) |
| `guest_reviews.reservation_id → reservations` | Deleted with it |
| `vendor_invoices.expense_id → expenses` | The bill is kept and its expense link is cleared |

**What happens to existing data.** Each key is first added as `NOT VALID`, which enforces it at once for new and changed rows. It is then validated only if no existing row breaks it. If some old row already points to a missing record, the key stays `NOT VALID` and the deploy log reports how many rows. Nothing is changed or deleted. To check the state in production:

```sql
SELECT conname, convalidated FROM pg_constraint WHERE conname LIKE '%_fkey' AND NOT convalidated;
```

**Matching changes in the API.**
- Deleting a staff account that appears in the ledger is refused with a clear message.
- Deleting a unit is refused when ledger lines or write-offs reference the unit or its reservations, as it already was for units with payments or expenses.

### 5.2 Still not enforced

These columns refer to another table, but there is no foreign key, so the database will accept a value that points nowhere. They are drawn as dashed lines in the diagrams and marked "not enforced" in the dictionary.

- **Ledger sources**: `ledger_entries.source_id` and `ledger_events.source_id`. These are text and polymorphic (the table depends on `source_type`), so they cannot have a single foreign key.
- **WordPress unit id**: `unit_daily_prices.wp_post_id`, `unit_blocked_dates.wp_post_id`, and `listing_wp_id` on `bookings`, `inquiries`, `reviews` and `wishlist_items` (proposal step 5).
- **Others**: guest notification, promo, wishlist, inbox, chatbot, audit and partner-webhook links, listed in the dictionary.

## 6. Data types to know about

- **Money** is mostly `numeric(14,2)` (53 columns) or `numeric(12,2)` (28 columns). The ledger uses `numeric(19,4)`.
- **25 money columns are whole numbers (`integer`)**: every unit price field (`units.price_*`, `unit_daily_prices.price`), website totals (`bookings.total_egp`, `inquiries.total_egp`), fees on the unit, and promo discounts.
- **Some percentages and rates are floating point (`real`)**, which cannot hold exact decimals:
  - commission percentages: `units.company_commission_pct`, `units.company_commission_owner_pct`, `units.commission_tenant_pct`, `staff_users.sales_commission_pct`
  - `reservations.down_payment`
  - `staff_salary_deductions.daily_rate`
- **Timestamps** are `timestamptz` almost everywhere. The inbox tables store times as `bigint` milliseconds since 1970 (42 columns).
- **Currency** is on `reservations.currency` with `exchange_rate`, on `ledger_lines.currency` and `fx_rate`, and on bookings and finance calendar items. EGP is the base currency, and payment amounts are in EGP (section 4.1).
- **Rounding and arithmetic rules** for new accounting code are in `docs/finance/MONEY_AND_ROUNDING_POLICY.md` in the code repository: decimal arithmetic, round half-up to the currency's decimals, largest-remainder splits.

## 7. Where to find more

| File | Contents |
|---|---|
| `DATA_DICTIONARY.md` | Every table: purpose, every column (type, null, default, key/link, allowed values), other rules, indexes, triggers; plus views and database functions |
| `diagrams/*.png`, `*.svg` | Overview, finance spine, and one diagram per area. `.mmd` sources in `diagrams/source/` |
| `schema.dbml` | The whole schema in DBML. Paste it into dbdiagram.io to explore and rearrange it interactively |
| `schema.json` | Machine-readable dump (tables, columns, constraints, indexes, triggers, functions, views) |
| `RESTRUCTURE_PROPOSAL.md` | What we recommend changing (and not changing) to make the finance build easier |
| In the code repository: `docs/finance/` | Accounting architecture, decisions register, posting controls, migration and go-live records |
