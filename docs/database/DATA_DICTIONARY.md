# Data dictionary

Every table and view in the production database schema (`public`), built by applying all 194 migrations in `Server/supabase/migrations` to an empty PostgreSQL 17 database and reading the result back. Generated 2026-12-14.

**158 tables/views · 1917 columns · 295 foreign keys · 200 check constraints · 391 indexes.**

How to read the column tables:

- **Key**: PK = primary key; FK → table.column = enforced foreign key (with what happens on delete); link → table.column = a link that exists in meaning but is **not enforced** by the database; UQ = unique.
- **Null**: "yes" means the column may be empty.
- **Allowed values** come from the table's CHECK constraints.
- Links to `staff_users` named `*_by` (created_by, approved_by, …) record who did something.

## Contents

- [Finance: general ledger (double-entry)](#finance-general-ledger-double-entry) (10)
- [Finance: operations and subledgers](#finance-operations-and-subledgers) (32)
- [Reservations and guest stays (PMS)](#reservations-and-guest-stays-pms) (13)
- [Units, projects and pricing](#units-projects-and-pricing) (10)
- [Channel manager (OTAs)](#channel-manager-otas) (5)
- [Website guests and bookings](#website-guests-and-bookings) (15)
- [Owners and unit acquisition](#owners-and-unit-acquisition) (6)
- [Inbox, leads and chatbot (CRM)](#inbox-leads-and-chatbot-crm) (26)
- [Staff, HR and payroll](#staff-hr-and-payroll) (24)
- [KPIs and scorecards](#kpis-and-scorecards) (10)
- [System, site and audit](#system-site-and-audit) (7)

---

## Finance: general ledger (double-entry)

The immutable double-entry ledger: chart of accounts, journal entries and lines, posting events, periods, policies and controls.

| Table | Purpose |
|---|---|
| [`ledger_accounts`](#ledger_accounts) | Chart of accounts. One row per account code; parent_code builds the tree; normal_balance is debit or credit. |
| [`ledger_approvals`](#ledger_approvals) | Recorded approvals for controlled ledger actions (who approved what, in which transaction). |
| [`ledger_control_log`](#ledger_control_log) | Audit log of changes to ledger controls/settings (old value, new value, who, why). |
| [`ledger_entries`](#ledger_entries) | Journal entry headers. Immutable once posted; corrections are reversals (reverses_id / reversed_by_id) or replacements (replaces_id). source_module/source_type/source_id say which business record produced the entry. |
| [`ledger_events`](#ledger_events) | Posting outbox. Every business event that must reach the ledger is recorded here with an idempotency key, then turned into an entry (entry_id). |
| [`ledger_identity_keys`](#ledger_identity_keys) | Keys used to attest which staff user performed a ledger write (actor verification). Secrets; never export values. |
| [`ledger_lines`](#ledger_lines) | Journal lines (debit/credit per account) in transaction currency and in base currency (EGP), with analysis dimensions: unit, project, reservation, owner, employee, vendor, tax code. |
| [`ledger_periods`](#ledger_periods) | Accounting periods (YYYY-MM) and whether they are open or closed, with who closed/reopened them and why. |
| [`ledger_policies`](#ledger_policies) | Versioned accounting policy settings (revenue presentation, VAT base), with their approvals. Entries record the policy_version used. |
| [`ledger_reconciliation_runs`](#ledger_reconciliation_runs) | Results of reconciliation runs between the ledger and the operational records, per period. |

### ledger_accounts

Chart of accounts. One row per account code; parent_code builds the tree; normal_balance is debit or credit.

Primary key: `code`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `code` | varchar(12) | no |  | PK |  |
| 2 | `name` | text | no |  |  |  |
| 3 | `account_type` | text | no |  |  | Allowed: `asset`, `liability`, `equity`, `revenue`, `cost_of_revenue`, `expense` |
| 4 | `subtype` | text | yes |  |  |  |
| 5 | `parent_code` | varchar(12) | yes |  | FK → `ledger_accounts.code` (no action) |  |
| 6 | `normal_balance` | text | no |  |  | Allowed: `debit`, `credit` |
| 7 | `currency` | char(3) | yes |  |  |  |
| 8 | `is_system` | boolean | no | false |  |  |
| 9 | `active` | boolean | no | true |  |  |
| 10 | `description` | text | yes |  |  |  |
| 11 | `created_at` | timestamptz | no | now() |  |  |
| 12 | `updated_at` | timestamptz | no | now() |  |  |

Triggers: `ledger_accounts_guard` (BEFORE DELETE,UPDATE)

### ledger_approvals

Recorded approvals for controlled ledger actions (who approved what, in which transaction).

Primary key: `id` · Unique: `purpose` + `subject` + `approver_id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | bigint | no | auto-number | PK |  |
| 2 | `purpose` | text | no |  |  | Allowed: `policy_d01`, `policy_vat`, `closed_period_adjustment`, `commission_correction` |
| 3 | `subject` | text | no |  |  |  |
| 4 | `approver_id` | integer | no |  |  |  |
| 5 | `approved_at` | timestamptz | no | now() |  |  |
| 6 | `approved_txid` | bigint | no | txid_current() |  |  |

<details><summary>Indexes (1)</summary>

- `UNIQUE INDEX ledger_approvals_purpose_subject_approver_id_key USING btree (purpose, subject, approver_id)`

</details>

Triggers: `ledger_approvals_guard` (BEFORE INSERT,UPDATE,DELETE)

### ledger_control_log

Audit log of changes to ledger controls/settings (old value, new value, who, why).

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | bigint | no | auto-number | PK |  |
| 2 | `control` | text | no |  |  |  |
| 3 | `old_value` | text | yes |  |  |  |
| 4 | `new_value` | text | yes |  |  |  |
| 5 | `actor_id` | integer | yes |  |  |  |
| 6 | `reason` | text | yes |  |  |  |
| 7 | `changed_at` | timestamptz | no | now() |  |  |

Triggers: `ledger_control_log_append_only` (BEFORE DELETE,UPDATE,INSERT)

### ledger_entries

Journal entry headers. Immutable once posted; corrections are reversals (reverses_id / reversed_by_id) or replacements (replaces_id). source_module/source_type/source_id say which business record produced the entry.

Primary key: `id` · Unique: `idempotency_key`; `number`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | bigint | no | auto-number | PK |  |
| 2 | `number` | text | no |  | UQ |  |
| 3 | `transaction_date` | date | no |  |  |  |
| 4 | `posting_date` | date | no | ((now() AT TIME ZONE 'Africa/Cairo'::text))::date |  |  |
| 5 | `period` | char(7) | no |  |  |  |
| 6 | `description` | text | no |  |  |  |
| 7 | `source_module` | text | no |  |  |  |
| 8 | `source_type` | text | no |  |  |  |
| 9 | `source_id` | text | no |  | link → `(payments, expenses, reservations, … by source_type)` (not enforced) | Id of the business record that produced this entry; which table depends on source_type. |
| 10 | `source_version` | integer | no | 1 |  |  |
| 11 | `origin` | text | no |  |  | Allowed: `system`, `manual`, `migrated`, `adjustment`, `reversal` |
| 12 | `status` | text | no | 'posted'::text |  | Allowed: `posted`, `reversed` |
| 13 | `reverses_id` | bigint | yes |  | FK → `ledger_entries.id` (no action) |  |
| 14 | `reversed_by_id` | bigint | yes |  | FK → `ledger_entries.id` (no action) |  |
| 15 | `idempotency_key` | text | no |  | UQ |  |
| 16 | `policy_version` | text | yes |  | FK → `ledger_policies.version` (no action) |  |
| 17 | `replaces_id` | bigint | yes |  | FK → `ledger_entries.id` (no action) |  |
| 18 | `payload_hash` | text | yes |  |  |  |
| 19 | `created_by` | integer | yes |  |  |  |
| 20 | `approved_by` | integer | yes |  |  |  |
| 21 | `created_txid` | bigint | no | txid_current() |  |  |
| 22 | `created_at` | timestamptz | no | now() |  |  |

Other rules (CHECK):
- `CHECK (((period)::text = to_char((transaction_date)::timestamp with time zone, 'YYYY-MM'::text)))`
- `CHECK (((origin <> ALL (ARRAY['manual'::text, 'adjustment'::text, 'reversal'::text])) OR (created_by IS NOT NULL)))`
- `CHECK (((origin = 'reversal'::text) = (reverses_id IS NOT NULL)))`

<details><summary>Indexes (6)</summary>

- `UNIQUE INDEX ledger_entries_idempotency_key_key USING btree (idempotency_key)`
- `UNIQUE INDEX ledger_entries_number_key USING btree (number)`
- `UNIQUE INDEX ledger_entries_one_replacement USING btree (replaces_id) WHERE (replaces_id IS NOT NULL)`
- `UNIQUE INDEX ledger_entries_one_reversal USING btree (reverses_id) WHERE (reverses_id IS NOT NULL)`
- `INDEX ledger_entries_period_idx USING btree (period)`
- `INDEX ledger_entries_source_idx USING btree (source_type, source_id)`

</details>

Triggers: `ledger_entries_guard` (BEFORE UPDATE,DELETE); `ledger_entries_insert_guard` (BEFORE INSERT); `ledger_entry_balance_check` (AFTER INSERT); `ledger_reversal_mirror_check` (AFTER INSERT)

### ledger_events

Posting outbox. Every business event that must reach the ledger is recorded here with an idempotency key, then turned into an entry (entry_id).

Primary key: `id` · Unique: `idempotency_key`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | bigint | no | auto-number | PK |  |
| 2 | `event_type` | text | no |  |  |  |
| 3 | `source_type` | text | no |  |  |  |
| 4 | `source_id` | text | no |  | link → `(payments, expenses, reservations, … by source_type)` (not enforced) | Id of the business record behind this event; which table depends on source_type. |
| 5 | `source_version` | integer | no | 1 |  |  |
| 6 | `payload` | jsonb | no | '{}'::jsonb |  |  |
| 7 | `idempotency_key` | text | no |  | UQ |  |
| 8 | `status` | text | no | 'pending'::text |  | Allowed: `pending`, `posted`, `failed`, `skipped`, `held` |
| 9 | `error` | text | yes |  |  |  |
| 10 | `entry_id` | bigint | yes |  | FK → `ledger_entries.id` (no action) |  |
| 11 | `created_at` | timestamptz | no | now() |  |  |
| 12 | `processed_at` | timestamptz | yes |  |  |  |

<details><summary>Indexes (2)</summary>

- `UNIQUE INDEX ledger_events_idempotency_key_key USING btree (idempotency_key)`
- `INDEX ledger_events_open_idx USING btree (status, id) WHERE (status = ANY (ARRAY['pending'::text, 'failed'::text, 'held'::text]))`

</details>

### ledger_identity_keys

Keys used to attest which staff user performed a ledger write (actor verification). Secrets; never export values.

Primary key: `key_id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `key_id` | text | no |  | PK |  |
| 2 | `secret` | bytea | no |  |  |  |
| 3 | `active` | boolean | no | true |  |  |
| 4 | `created_at` | timestamptz | no | now() |  |  |

Other rules (CHECK):
- `CHECK ((key_id ~ '^[A-Za-z0-9_-]{1,40}$'::text))`
- `CHECK ((length(secret) >= 32))`

Triggers: `ledger_identity_keys_guard` (BEFORE DELETE,UPDATE)

### ledger_lines

Journal lines (debit/credit per account) in transaction currency and in base currency (EGP), with analysis dimensions: unit, project, reservation, owner, employee, vendor, tax code.

Primary key: `id` · Unique: `entry_id` + `line_no`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | bigint | no | auto-number | PK |  |
| 2 | `entry_id` | bigint | no |  | FK → `ledger_entries.id` (no action) |  |
| 3 | `line_no` | integer | no |  |  |  |
| 4 | `account_code` | varchar(12) | no |  | FK → `ledger_accounts.code` (no action) |  |
| 5 | `debit` | numeric(19,4) | no | 0 |  |  |
| 6 | `credit` | numeric(19,4) | no | 0 |  |  |
| 7 | `currency` | char(3) | no | 'EGP'::bpchar |  |  |
| 8 | `fx_rate` | numeric(18,8) | no | 1 |  |  |
| 9 | `base_debit` | numeric(19,4) | no | 0 |  |  |
| 10 | `base_credit` | numeric(19,4) | no | 0 |  |  |
| 11 | `memo` | text | yes |  |  |  |
| 12 | `unit_id` | uuid | yes |  | FK → `units.id` (no action) |  |
| 13 | `project` | text | yes |  |  |  |
| 14 | `reservation_id` | integer | yes |  | FK → `reservations.id` (no action) |  |
| 15 | `owner_id` | integer | yes |  | FK → `staff_users.id` (no action) | Owner dimension: staff_users.id of an owner (role owner). |
| 16 | `employee_id` | integer | yes |  | FK → `staff_users.id` (no action) | Employee dimension: staff_users.id. |
| 17 | `vendor_id` | integer | yes |  | FK → `vendors.id` (no action) |  |
| 18 | `tax_code` | text | yes |  |  |  |

Other rules (CHECK):
- `CHECK ((base_credit >= (0)::numeric))`
- `CHECK ((base_debit >= (0)::numeric))`
- `CHECK ((((debit > (0)::numeric) AND (credit = (0)::numeric)) OR ((credit > (0)::numeric) AND (debit = (0)::numeric))))`
- `CHECK ((credit >= (0)::numeric))`
- `CHECK ((debit >= (0)::numeric))`
- `CHECK ((fx_rate > (0)::numeric))`

<details><summary>Indexes (9)</summary>

- `INDEX idx_ledger_lines_employee USING btree (employee_id) WHERE (employee_id IS NOT NULL)`
- `INDEX idx_ledger_lines_owner USING btree (owner_id) WHERE (owner_id IS NOT NULL)`
- `INDEX idx_ledger_lines_reservation USING btree (reservation_id) WHERE (reservation_id IS NOT NULL)`
- `INDEX idx_ledger_lines_unit USING btree (unit_id) WHERE (unit_id IS NOT NULL)`
- `INDEX idx_ledger_lines_vendor USING btree (vendor_id) WHERE (vendor_id IS NOT NULL)`
- `INDEX ledger_lines_account_idx USING btree (account_code)`
- `UNIQUE INDEX ledger_lines_entry_id_line_no_key USING btree (entry_id, line_no)`
- `INDEX ledger_lines_reservation_idx USING btree (reservation_id) WHERE (reservation_id IS NOT NULL)`
- `INDEX ledger_lines_unit_idx USING btree (unit_id) WHERE (unit_id IS NOT NULL)`

</details>

Triggers: `ledger_lines_guard` (BEFORE UPDATE,DELETE); `ledger_lines_insert_guard` (BEFORE INSERT)

### ledger_periods

Accounting periods (YYYY-MM) and whether they are open or closed, with who closed/reopened them and why.

Primary key: `period`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `period` | char(7) | no |  | PK |  |
| 2 | `status` | text | no | 'open'::text |  | Allowed: `open`, `closing`, `closed` |
| 3 | `closed_by` | integer | yes |  |  |  |
| 4 | `closed_at` | timestamptz | yes |  |  |  |
| 5 | `reopened_by` | integer | yes |  |  |  |
| 6 | `reopened_at` | timestamptz | yes |  |  |  |
| 7 | `reopen_reason` | text | yes |  |  |  |

Triggers: `ledger_periods_guard` (BEFORE UPDATE,INSERT,DELETE)

### ledger_policies

Versioned accounting policy settings (revenue presentation, VAT base), with their approvals. Entries record the policy_version used.

Primary key: `version`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `version` | text | no |  | PK |  |
| 2 | `effective_from` | date | no |  |  |  |
| 3 | `settings` | jsonb | no |  |  |  |
| 4 | `status` | text | no | 'draft'::text |  | Allowed: `draft`, `approved`, `retired` |
| 5 | `approved_by` | integer | yes |  |  |  |
| 6 | `approved_at` | timestamptz | yes |  |  |  |
| 7 | `approval_ref` | text | yes |  |  |  |
| 8 | `vat_approved_by` | integer | yes |  |  |  |
| 9 | `vat_approved_at` | timestamptz | yes |  |  |  |
| 10 | `vat_approval_ref` | text | yes |  |  |  |
| 11 | `created_by` | integer | yes |  |  |  |
| 12 | `created_at` | timestamptz | no | now() |  |  |

Other rules (CHECK):
- `CHECK (((status <> 'approved'::text) OR ((approved_by IS NOT NULL) AND (approved_at IS NOT NULL) AND (approval_ref IS NOT NULL) AND (vat_approved_by IS NOT NULL) AND (vat_approved_at IS NOT NULL) AND (vat_approval_ref IS NOT NULL) AND (settings ? 'revenue_presentation'::text) AND (settings ? 'vat_base'::text))))`

<details><summary>Indexes (1)</summary>

- `UNIQUE INDEX ledger_policies_one_approved_per_date USING btree (effective_from) WHERE (status = 'approved'::text)`

</details>

Triggers: `ledger_policies_guard` (BEFORE INSERT,UPDATE,DELETE)

### ledger_reconciliation_runs

Results of reconciliation runs between the ledger and the operational records, per period.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | bigint | no | auto-number | PK |  |
| 2 | `ran_at` | timestamptz | no | now() |  |  |
| 3 | `trigger` | text | no |  |  | Allowed: `nightly`, `manual` |
| 4 | `run_by` | integer | yes |  |  |  |
| 5 | `period_from` | date | no |  |  |  |
| 6 | `period_to` | date | no |  |  |  |
| 7 | `clean` | boolean | no |  |  |  |
| 8 | `buckets` | jsonb | no |  |  |  |
| 9 | `account_differences` | jsonb | no | '[]'::jsonb |  |  |
| 10 | `sample` | jsonb | no | '[]'::jsonb |  |  |

Other rules (CHECK):
- `CHECK ((period_from <= period_to))`

<details><summary>Indexes (1)</summary>

- `INDEX ledger_reconciliation_runs_ran_at USING btree (ran_at DESC)`

</details>

Triggers: `ledger_reconciliation_runs_append_only` (BEFORE UPDATE,DELETE)

---

## Finance: operations and subledgers

Money moving in and out before it reaches the ledger: payments, expenses, vendor bills, petty cash, owner settlements and payouts, receivables, cash planning, and the older finance tables.

| Table | Purpose |
|---|---|
| [`ar_bad_debt_provisions`](#ar_bad_debt_provisions) | Monthly bad-debt provision by ageing bucket. |
| [`ar_collection_actions`](#ar_collection_actions) | Receivables follow-up actions on a reservation (calls, disputes, next action date). |
| [`ar_write_offs`](#ar_write_offs) | Approved write-offs of unpaid reservation balances. |
| [`cash_forecast_entries`](#cash_forecast_entries) | Weekly cash forecast (and actuals) by category. |
| [`cash_ledger`](#cash_ledger) | Company cash book (in/out). Still written when petty cash is moved to expenses and paid by the company, and read by the cash-flow screen. |
| [`close_checklist_items`](#close_checklist_items) | Month-end close tasks for a given month, with who completed them and evidence. |
| [`close_checklist_templates`](#close_checklist_templates) | Template of month-end close tasks. |
| [`commissions`](#commissions) | Per-reservation commission rows from before commission snapshots (user, type, % and amount); moved with a reservation when it is transferred. Current splits are in reservations.commission_snapshot. |
| [`expenses`](#expenses) | Company and unit expenses (category, amount, who paid, account paid from, tax mode), optionally charged to a unit or owner. |
| [`finance_calendar_payments`](#finance_calendar_payments) | Scheduled payments and receipts (cheques, instalments, recurring bills) with due dates and status. |
| [`financial_bank_snapshots`](#financial_bank_snapshots) | Bank statement balances by account and date, for reconciliation. |
| [`financial_custom_accounts`](#financial_custom_accounts) | Extra accounts added to the older chart of accounts. |
| [`financial_developers`](#financial_developers) | Real-estate developers that manual entries can be booked against. |
| [`financial_manual_entries`](#financial_manual_entries) | Manual journal entries made in the Financial System (debit account, credit account, amount), e.g. developer payments. In active use; the finance engine includes them. |
| [`financial_owner_holdbacks`](#financial_owner_holdbacks) | Amounts held back from an owner's payout (and whether released). |
| [`financial_period_closes`](#financial_period_closes) | Months closed under the older engine, with the P&L at close. |
| [`financial_posted_entries`](#financial_posted_entries) | Frozen copies of journal entries for closed months under the older engine (kept as opening history). |
| [`financial_reconciled_entries`](#financial_reconciled_entries) | Which journal entries were ticked as reconciled against a bank account. |
| [`financial_recurring_charges`](#financial_recurring_charges) | Recurring monthly charges (label, account, amount, day of month). |
| [`financial_settings`](#financial_settings) | Finance key/value settings (including ledger_reports: whether reports read the engine or the stored ledger). |
| [`owner_payout_details`](#owner_payout_details) | Each owner's saved payout details (bank/wallet). |
| [`owner_payout_requests`](#owner_payout_requests) | Owner requests to be paid out, with 2FA, review, payout method and payment reference. |
| [`owner_settlements`](#owner_settlements) | Owner statements per period: gross, company commission and net due to the owner. |
| [`payment_run_items`](#payment_run_items) | Which vendor invoices are in which payment run. |
| [`payment_runs`](#payment_runs) | Batches of supplier bills paid together. |
| [`payments`](#payments) | Money received from guests (or refunded): amount, date, method, bank/treasury account, approval and finance review. Linked to a PMS reservation and/or a website booking. |
| [`petty_cash`](#petty_cash) | Petty cash movements per location/account (cash in, cash out, transfers, advances), optionally linked to an expense, reservation, unit or owner. |
| [`petty_cash_accounts`](#petty_cash_accounts) | Petty cash boxes (per location), their treasury/ledger account and opening amount. |
| [`petty_cash_settings`](#petty_cash_settings) | Settings for petty cash. |
| [`reservation_commission_corrections`](#reservation_commission_corrections) | Approved corrections to a reservation's commission snapshot (before/after, reason, approver). |
| [`vendor_invoices`](#vendor_invoices) | Supplier bills: amount, withholding tax, net payable, approval and payment. |
| [`vendors`](#vendors) | Suppliers, with tax id and payment details. |

### ar_bad_debt_provisions

Monthly bad-debt provision by ageing bucket.

Primary key: `id` · Unique: `period_month`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `period_month` | text | no |  | UQ |  |
| 3 | `bucket_0_30_pct` | numeric(5,2) | yes | 0 |  |  |
| 4 | `bucket_31_60_pct` | numeric(5,2) | yes | 1 |  |  |
| 5 | `bucket_61_90_pct` | numeric(5,2) | yes | 5 |  |  |
| 6 | `bucket_90_plus_pct` | numeric(5,2) | yes | 20 |  |  |
| 7 | `total_ar` | numeric(12,2) | yes | 0 |  |  |
| 8 | `total_provision` | numeric(12,2) | yes | 0 |  |  |
| 9 | `notes` | text | yes |  |  |  |
| 10 | `created_by` | integer | yes |  | FK → `staff_users.id` (no action) |  |
| 11 | `created_at` | timestamptz | yes | now() |  |  |

<details><summary>Indexes (1)</summary>

- `UNIQUE INDEX ar_bad_debt_provisions_period_month_key USING btree (period_month)`

</details>

### ar_collection_actions

Receivables follow-up actions on a reservation (calls, disputes, next action date).

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `reservation_id` | integer | no |  | FK → `reservations.id` (cascade) |  |
| 3 | `action_type` | text | no |  |  |  |
| 4 | `notes` | text | yes |  |  |  |
| 5 | `next_action_date` | date | yes |  |  |  |
| 6 | `amount_disputed` | numeric(12,2) | yes | 0 |  |  |
| 7 | `created_by` | integer | yes |  | FK → `staff_users.id` (no action) |  |
| 8 | `created_at` | timestamptz | yes | now() |  |  |

### ar_write_offs

Approved write-offs of unpaid reservation balances.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `reservation_id` | integer | no |  | FK → `reservations.id` (no action) |  |
| 3 | `amount` | numeric(12,2) | no |  |  |  |
| 4 | `reason` | text | yes |  |  |  |
| 5 | `approved_by` | integer | yes |  | FK → `staff_users.id` (no action) |  |
| 6 | `approved_at` | timestamptz | yes |  |  |  |
| 7 | `status` | text | yes | 'pending'::text |  |  |
| 8 | `created_by` | integer | yes |  | FK → `staff_users.id` (no action) |  |
| 9 | `created_at` | timestamptz | yes | now() |  |  |

### cash_forecast_entries

Weekly cash forecast (and actuals) by category.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `week_start` | date | no |  |  |  |
| 3 | `category` | text | no |  |  |  |
| 4 | `amount` | numeric(12,2) | no |  |  |  |
| 5 | `is_actual` | boolean | yes | false |  |  |
| 6 | `notes` | text | yes |  |  |  |
| 7 | `created_by` | integer | yes |  | FK → `staff_users.id` (no action) |  |
| 8 | `created_at` | timestamptz | yes | now() |  |  |
| 9 | `updated_at` | timestamptz | yes | now() |  |  |

### cash_ledger

Company cash book (in/out). Still written when petty cash is moved to expenses and paid by the company, and read by the cash-flow screen.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `entry_type` | varchar(20) | no |  |  | Allowed: `in`, `out` |
| 3 | `category` | varchar(100) | yes |  |  |  |
| 4 | `description` | text | no |  |  |  |
| 5 | `amount` | numeric(14,2) | no |  |  |  |
| 6 | `entry_date` | date | no | CURRENT_DATE |  |  |
| 7 | `reference` | text | yes |  |  |  |
| 8 | `created_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 9 | `created_at` | timestamptz | yes | now() |  |  |

### close_checklist_items

Month-end close tasks for a given month, with who completed them and evidence.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `period_month` | text | no |  |  |  |
| 3 | `template_id` | integer | yes |  | FK → `close_checklist_templates.id` (no action) |  |
| 4 | `title` | text | no |  |  |  |
| 5 | `description` | text | yes |  |  |  |
| 6 | `owner_role` | text | yes |  |  |  |
| 7 | `status` | text | yes | 'pending'::text |  |  |
| 8 | `completed_by` | integer | yes |  | FK → `staff_users.id` (no action) |  |
| 9 | `completed_at` | timestamptz | yes |  |  |  |
| 10 | `evidence_notes` | text | yes |  |  |  |
| 11 | `created_at` | timestamptz | yes | now() |  |  |

<details><summary>Indexes (1)</summary>

- `UNIQUE INDEX uq_checklist_period_template USING btree (period_month, template_id)`

</details>

### close_checklist_templates

Template of month-end close tasks.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `task_order` | integer | no |  |  |  |
| 3 | `title` | text | no |  |  |  |
| 4 | `description` | text | yes |  |  |  |
| 5 | `owner_role` | text | yes |  |  |  |
| 6 | `required_before_close` | boolean | yes | true |  |  |
| 7 | `created_at` | timestamptz | yes | now() |  |  |

### commissions

Per-reservation commission rows from before commission snapshots (user, type, % and amount); moved with a reservation when it is transferred. Current splits are in reservations.commission_snapshot.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `reservation_id` | integer | no |  | FK → `reservations.id` (no action) |  |
| 3 | `user_id` | integer | no |  | FK → `staff_users.id` (no action) |  |
| 4 | `commission_type` | varchar(100) | no |  |  | Allowed: `sales`, `operation_specialist`, `operation_manager`, `reservation_manager` |
| 5 | `percentage` | real | no |  |  |  |
| 6 | `amount` | numeric(14,2) | no |  |  |  |
| 7 | `created_at` | timestamptz | yes | now() |  |  |

### expenses

Company and unit expenses (category, amount, who paid, account paid from, tax mode), optionally charged to a unit or owner.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `unit_id` | uuid | yes |  | FK → `units.id` (no action) |  |
| 3 | `description` | text | no |  |  |  |
| 4 | `amount` | numeric(14,2) | no |  |  |  |
| 5 | `paid_by` | varchar(50) | no |  |  | Allowed: `company`, `owner`, `tenant` |
| 6 | `expense_date` | date | no |  |  |  |
| 7 | `notes` | text | yes |  |  |  |
| 8 | `created_by` | integer | no |  | FK → `staff_users.id` (no action) |  |
| 9 | `created_at` | timestamptz | yes | now() |  |  |
| 10 | `category` | varchar(40) | no | 'other'::character varying |  | Allowed: `marketing`, `salary`, `housekeeping_cost`, `utilities_cost`, `other` |
| 11 | `owner_id` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 12 | `paid_from_account` | text | yes |  |  |  |
| 13 | `tax_mode` | text | no | 'auto'::text |  |  |

<details><summary>Indexes (3)</summary>

- `INDEX expenses_category_date_idx USING btree (category, expense_date)`
- `INDEX expenses_category_idx USING btree (category)`
- `INDEX idx_expenses_owner_id USING btree (owner_id)`

</details>

### finance_calendar_payments

Scheduled payments and receipts (cheques, instalments, recurring bills) with due dates and status.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `title` | varchar(255) | no |  |  |  |
| 3 | `amount` | numeric(14,2) | no | 0 |  |  |
| 4 | `currency` | varchar(8) | no | 'EGP'::character varying |  |  |
| 5 | `due_date` | date | no |  |  |  |
| 6 | `direction` | varchar(8) | no | 'out'::character varying |  | Allowed: `out`, `in` |
| 7 | `category` | varchar(64) | yes |  |  |  |
| 8 | `status` | varchar(24) | no | 'pending'::character varying |  | Allowed: `pending`, `paid`, `cancelled` |
| 9 | `paid_at` | timestamptz | yes |  |  |  |
| 10 | `notes` | text | yes |  |  |  |
| 11 | `account_code` | varchar(16) | yes |  |  |  |
| 12 | `related_ref` | text | yes |  |  |  |
| 13 | `created_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 14 | `updated_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 15 | `created_at` | timestamptz | no | now() |  |  |
| 16 | `updated_at` | timestamptz | no | now() |  |  |
| 17 | `treasury_account_code` | varchar(16) | yes |  |  |  |
| 18 | `series_id` | varchar(40) | yes |  |  |  |
| 19 | `series_index` | integer | yes |  |  |  |
| 20 | `series_count` | integer | yes |  |  |  |
| 21 | `paid_date` | date | yes |  |  |  |
| 22 | `journal_entry_id` | integer | yes |  | FK → `financial_manual_entries.id` (set null) |  |
| 23 | `payment_mode` | varchar(12) | no | 'transfer'::character varying |  | Allowed: `transfer`, `cheque` |
| 24 | `cheque_number` | varchar(64) | yes |  |  |  |
| 25 | `cheque_photo_url` | text | yes |  |  |  |

Other rules (CHECK):
- `CHECK ((btrim((title)::text) <> ''::text))`

<details><summary>Indexes (3)</summary>

- `INDEX finance_calendar_payments_due_date_idx USING btree (due_date)`
- `INDEX finance_calendar_payments_series_idx USING btree (series_id)`
- `INDEX finance_calendar_payments_status_idx USING btree (status)`

</details>

### financial_bank_snapshots

Bank statement balances by account and date, for reconciliation.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `account_code` | varchar(16) | no |  |  |  |
| 3 | `statement_date` | date | no |  |  |  |
| 4 | `statement_balance` | numeric(14,2) | no |  |  |  |
| 5 | `notes` | text | yes |  |  |  |
| 6 | `created_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 7 | `created_at` | timestamptz | no | now() |  |  |

### financial_custom_accounts

Extra accounts added to the older chart of accounts.

Primary key: `code`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `code` | varchar(12) | no |  | PK |  |
| 2 | `name` | text | no |  |  |  |
| 3 | `account_group` | varchar(20) | no |  |  | Allowed: `assets`, `liabilities`, `equity`, `revenue`, `expenses` |
| 4 | `parent_code` | varchar(12) | yes |  |  |  |
| 5 | `created_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 6 | `created_at` | timestamptz | no | now() |  |  |

<details><summary>Indexes (1)</summary>

- `INDEX financial_custom_accounts_group_idx USING btree (account_group)`

</details>

Triggers: `financial_custom_accounts_ledger_sync` (AFTER INSERT,DELETE,UPDATE)

### financial_developers

Real-estate developers that manual entries can be booked against.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `name` | text | no |  |  |  |
| 3 | `created_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 4 | `created_at` | timestamptz | no | now() |  |  |

Other rules (CHECK):
- `CHECK ((btrim(name) <> ''::text))`

<details><summary>Indexes (1)</summary>

- `UNIQUE INDEX financial_developers_name_uidx USING btree (lower(btrim(name)))`

</details>

### financial_manual_entries

Manual journal entries made in the Financial System (debit account, credit account, amount), e.g. developer payments. In active use; the finance engine includes them.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `entry_type` | varchar(20) | no |  |  | Allowed: `revenue`, `expense`, `miscellaneous`, `journal` |
| 3 | `misc_flow` | varchar(10) | yes |  |  | Allowed: `in`, `out` |
| 4 | `description` | text | no |  |  |  |
| 5 | `amount` | numeric(14,2) | no |  |  |  |
| 6 | `entry_date` | date | no | CURRENT_DATE |  |  |
| 7 | `notes` | text | yes |  |  |  |
| 8 | `unit_id` | uuid | yes |  | FK → `units.id` (set null) |  |
| 9 | `created_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 10 | `created_at` | timestamptz | no | now() |  |  |
| 11 | `debit_account_code` | text | yes |  |  |  |
| 12 | `credit_account_code` | text | yes |  |  |  |
| 13 | `developer_id` | integer | yes |  | FK → `financial_developers.id` (restrict) |  |

Other rules (CHECK):
- `CHECK (((amount)::double precision > (0)::double precision))`

<details><summary>Indexes (2)</summary>

- `INDEX financial_manual_entries_date_idx USING btree (entry_date DESC)`
- `INDEX financial_manual_entries_type_idx USING btree (entry_type)`

</details>

### financial_owner_holdbacks

Amounts held back from an owner's payout (and whether released).

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `owner_id` | integer | no |  | FK → `staff_users.id` (no action) |  |
| 3 | `unit_id` | uuid | yes |  | FK → `units.id` (set null) |  |
| 4 | `amount` | numeric(14,2) | no |  |  |  |
| 5 | `reason` | text | yes |  |  |  |
| 6 | `is_released` | integer | no | 0 |  |  |
| 7 | `created_at` | timestamptz | no | now() |  |  |
| 8 | `created_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |

Other rules (CHECK):
- `CHECK (((amount)::double precision > (0)::double precision))`

### financial_period_closes

Months closed under the older engine, with the P&L at close.

Primary key: `year_month`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `year_month` | varchar(7) | no |  | PK |  |
| 2 | `pnl_amount` | numeric(14,2) | no | 0 |  |  |
| 3 | `closed_at` | timestamptz | no | now() |  |  |
| 4 | `closed_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 5 | `notes` | text | yes |  |  |  |

### financial_posted_entries

Frozen copies of journal entries for closed months under the older engine (kept as opening history).

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `year_month` | text | no |  |  |  |
| 3 | `kind` | text | no |  |  | Allowed: `frozen`, `adjustment` |
| 4 | `entry_id` | text | no |  |  |  |
| 5 | `entry_date` | date | no |  |  |  |
| 6 | `entry` | jsonb | no |  |  |  |
| 7 | `created_at` | timestamptz | no | now() |  |  |

<details><summary>Indexes (2)</summary>

- `INDEX financial_posted_entries_date_idx USING btree (entry_date)`
- `INDEX financial_posted_entries_month_idx USING btree (year_month, kind)`

</details>

### financial_reconciled_entries

Which journal entries were ticked as reconciled against a bank account.

Primary key: `entry_id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `entry_id` | text | no |  | PK |  |
| 2 | `account_code` | varchar(16) | no |  |  |  |
| 3 | `reconciled_at` | timestamptz | no | now() |  |  |
| 4 | `reconciled_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |

### financial_recurring_charges

Recurring monthly charges (label, account, amount, day of month).

Primary key: `kind`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `kind` | varchar(40) | no |  | PK | Allowed: `rent`, `utilities`, `buffet` |
| 2 | `label` | varchar(120) | no |  |  |  |
| 3 | `account_code` | varchar(16) | no |  |  |  |
| 4 | `amount_egp` | numeric(14,2) | no | 0 |  |  |
| 5 | `day_of_month` | integer | no | 1 |  |  |
| 6 | `is_active` | integer | no | 1 |  |  |
| 7 | `updated_at` | timestamptz | no | now() |  |  |
| 8 | `updated_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |

Other rules (CHECK):
- `CHECK (((amount_egp)::double precision >= (0)::double precision))`
- `CHECK (((day_of_month >= 1) AND (day_of_month <= 28)))`

### financial_settings

Finance key/value settings (including ledger_reports: whether reports read the engine or the stored ledger).

Primary key: `key`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `key` | varchar(40) | no |  | PK |  |
| 2 | `value_num` | real | yes |  |  |  |
| 3 | `value_text` | text | yes |  |  |  |
| 4 | `updated_at` | timestamptz | no | now() |  |  |

Triggers: `financial_settings_ledger_posting_guard` (BEFORE DELETE,UPDATE,INSERT); `financial_settings_ledger_posting_off_guard` (BEFORE UPDATE); `financial_settings_ledger_reports_guard` (BEFORE INSERT,DELETE,UPDATE)

### owner_payout_details

Each owner's saved payout details (bank/wallet).

Primary key: `owner_id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `owner_id` | integer | no |  | PK<br>FK → `staff_users.id` (cascade) |  |
| 2 | `method` | text | no | 'bank_transfer'::text |  | Allowed: `bank_transfer`, `instapay`, `cash` |
| 3 | `bank_name` | text | yes |  |  |  |
| 4 | `account_name` | text | yes |  |  |  |
| 5 | `account_number` | text | yes |  |  |  |
| 6 | `iban` | text | yes |  |  |  |
| 7 | `instapay` | text | yes |  |  |  |
| 8 | `phone` | text | yes |  |  |  |
| 9 | `updated_at` | timestamptz | no | now() |  |  |

### owner_payout_requests

Owner requests to be paid out, with 2FA, review, payout method and payment reference.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `owner_id` | integer | no |  | FK → `staff_users.id` (no action) |  |
| 3 | `settlement_id` | integer | yes |  | FK → `owner_settlements.id` (set null) |  |
| 4 | `amount` | numeric(14,2) | no |  |  |  |
| 5 | `status` | varchar(20) | no | 'requested'::character varying |  | Allowed: `requested`, `approved`, `rejected`, `paid`, `cancelled` |
| 6 | `two_fa_verified` | integer | no | 0 |  |  |
| 7 | `rejection_reason` | text | yes |  |  |  |
| 8 | `reviewed_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 9 | `reviewed_at` | timestamptz | yes |  |  |  |
| 10 | `created_at` | timestamptz | no | now() |  |  |
| 11 | `updated_at` | timestamptz | no | now() |  |  |
| 12 | `paid_from_account` | text | yes |  |  |  |
| 13 | `payout_method` | text | yes |  |  |  |
| 14 | `payout_details` | jsonb | yes |  |  |  |
| 15 | `owner_note` | text | yes |  |  |  |
| 16 | `payment_reference` | text | yes |  |  |  |
| 17 | `paid_at` | timestamptz | yes |  |  |  |
| 18 | `paid_by` | integer | yes |  | FK → `staff_users.id` (no action) |  |

Other rules (CHECK):
- `CHECK (((amount)::double precision > (0)::double precision))`

<details><summary>Indexes (2)</summary>

- `INDEX owner_payout_requests_owner_idx USING btree (owner_id)`
- `INDEX owner_payout_requests_status_idx USING btree (status)`

</details>

### owner_settlements

Owner statements per period: gross, company commission and net due to the owner.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `owner_id` | integer | no |  | FK → `staff_users.id` (no action) |  |
| 3 | `period_start` | date | no |  |  |  |
| 4 | `period_end` | date | no |  |  |  |
| 5 | `gross_amount` | numeric(14,2) | no | 0 |  |  |
| 6 | `commission_amount` | numeric(14,2) | no | 0 |  |  |
| 7 | `net_amount` | numeric(14,2) | no | 0 |  |  |
| 8 | `status` | varchar(20) | no | 'open'::character varying |  | Allowed: `open`, `ready`, `paid`, `disputed` |
| 9 | `notes` | text | yes |  |  |  |
| 10 | `created_at` | timestamptz | no | now() |  |  |
| 11 | `updated_at` | timestamptz | no | now() |  |  |

<details><summary>Indexes (2)</summary>

- `INDEX owner_settlements_owner_idx USING btree (owner_id)`
- `INDEX owner_settlements_status_idx USING btree (status)`

</details>

### payment_run_items

Which vendor invoices are in which payment run.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `run_id` | integer | no |  | FK → `payment_runs.id` (no action) |  |
| 3 | `invoice_id` | integer | no |  | FK → `vendor_invoices.id` (no action) |  |
| 4 | `amount` | numeric(12,2) | no |  |  |  |
| 5 | `wht_amount` | numeric(12,2) | yes | 0 |  |  |
| 6 | `net_payable` | numeric(12,2) | no |  |  |  |

### payment_runs

Batches of supplier bills paid together.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `run_date` | date | no |  |  |  |
| 3 | `total_amount` | numeric(12,2) | no | 0 |  |  |
| 4 | `total_wht` | numeric(12,2) | no | 0 |  |  |
| 5 | `total_net` | numeric(12,2) | no | 0 |  |  |
| 6 | `invoice_count` | integer | yes | 0 |  |  |
| 7 | `status` | text | no | 'draft'::text |  |  |
| 8 | `notes` | text | yes |  |  |  |
| 9 | `created_by` | integer | yes |  | FK → `staff_users.id` (no action) |  |
| 10 | `created_at` | timestamptz | yes | now() |  |  |

### payments

Money received from guests (or refunded): amount, date, method, bank/treasury account, approval and finance review. Linked to a PMS reservation and/or a website booking.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `reservation_id` | integer | yes |  | FK → `reservations.id` (no action) |  |
| 3 | `booking_id` | uuid | yes |  | FK → `bookings.id` (no action) |  |
| 4 | `amount` | numeric(14,2) | no |  |  | Amount in EGP (the book currency), also for USD reservations: the finance engine posts it as EGP and derives the dollar figure as amount / reservations.exchange_rate. Negative = refund. |
| 5 | `payment_date` | date | no | CURRENT_DATE |  |  |
| 6 | `payment_method` | varchar(50) | no |  |  | Allowed: `cash`, `bank_transfer`, `credit_card`, `online`, `paymob_card`, `instapay`, `other` |
| 7 | `reference_number` | varchar(255) | yes |  |  |  |
| 8 | `notes` | text | yes |  |  |  |
| 9 | `document_path` | text | yes |  |  |  |
| 10 | `document_name` | varchar(255) | yes |  |  |  |
| 11 | `is_approved` | integer | yes | 0 |  |  |
| 12 | `approved_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 13 | `approved_at` | timestamptz | yes |  |  |  |
| 14 | `status` | varchar(50) | yes | 'pending'::character varying |  | Allowed: `pending`, `successful`, `failed`, `cancelled` |
| 15 | `transaction_reference` | text | yes |  |  |  |
| 16 | `paid_at` | timestamptz | yes |  |  |  |
| 17 | `created_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 18 | `created_at` | timestamptz | yes | now() |  |  |
| 19 | `bank_account` | varchar(10) | yes |  |  | Allowed: `adib`, `cib` |
| 20 | `kind` | varchar(20) | no | 'collection'::character varying |  | Allowed: `collection`, `refund`, `forfeit` |
| 21 | `idempotency_key` | text | yes |  |  |  |
| 22 | `finance_review_status` | varchar(12) | yes |  |  | Allowed: `pending`, `reviewed` |
| 23 | `finance_reviewed_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 24 | `finance_reviewed_at` | timestamptz | yes |  |  |  |
| 25 | `finance_review_note` | text | yes |  |  |  |
| 26 | `finance_review_original` | jsonb | yes |  |  |  |
| 27 | `treasury_account_code` | varchar(16) | yes |  |  |  |
| 28 | `is_down_payment` | boolean | no | false |  |  |

<details><summary>Indexes (5)</summary>

- `INDEX payments_booking_id_idx USING btree (booking_id)`
- `INDEX payments_finance_review_pending_idx USING btree (created_at) WHERE ((finance_review_status)::text = 'pending'::text)`
- `UNIQUE INDEX payments_idempotency_key_uidx USING btree (idempotency_key) WHERE ((idempotency_key IS NOT NULL) AND (btrim(idempotency_key) <> ''::text))`
- `UNIQUE INDEX payments_method_reference_uidx USING btree (payment_method, transaction_reference) WHERE ((transaction_reference IS NOT NULL) AND (btrim(transaction_reference) <> ''::text))`
- `INDEX payments_reservation_id_idx USING btree (reservation_id)`

</details>

Triggers: `payments_flag_cash_review` (BEFORE UPDATE,INSERT)

### petty_cash

Petty cash movements per location/account (cash in, cash out, transfers, advances), optionally linked to an expense, reservation, unit or owner.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `location` | varchar(100) | no |  |  |  |
| 3 | `description` | text | no |  |  |  |
| 4 | `amount` | numeric(14,2) | no |  |  |  |
| 5 | `entry_type` | varchar(20) | no |  |  | Allowed: `in`, `out` |
| 6 | `entry_date` | date | no | CURRENT_DATE |  |  |
| 7 | `linked_expense_id` | integer | yes |  | FK → `expenses.id` (no action) |  |
| 8 | `linked_reservation_id` | integer | yes |  | FK → `reservations.id` (no action) |  |
| 9 | `created_by` | integer | no |  | FK → `staff_users.id` (no action) |  |
| 10 | `created_at` | timestamptz | yes | now() |  |  |
| 11 | `unit_id` | uuid | yes |  | FK → `units.id` (set null) |  |
| 12 | `paid_by` | text | yes | 'company'::text |  | Allowed: `company`, `owner`, `tenant` |
| 13 | `notes` | text | yes |  |  |  |
| 14 | `status` | text | yes | 'open'::text |  | Allowed: `open`, `moved` |
| 15 | `is_advance` | integer | yes | 0 |  |  |
| 16 | `res_from_date` | date | yes |  |  |  |
| 17 | `res_to_date` | date | yes |  |  |  |
| 18 | `moved_to` | text | yes |  |  |  |
| 19 | `owner_id` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 20 | `transfer_proof_path` | text | yes |  |  |  |
| 21 | `transfer_proof_name` | text | yes |  |  |  |
| 22 | `source` | text | yes |  |  |  |
| 23 | `source_ref` | text | yes |  |  |  |
| 24 | `entry_kind` | text | no | 'standard'::text |  | Allowed: `standard`, `loan`, `finance_transfer`, `ops_collection` |

<details><summary>Indexes (4)</summary>

- `INDEX idx_petty_cash_owner_id USING btree (owner_id)`
- `INDEX idx_petty_cash_paid_by USING btree (paid_by)`
- `INDEX idx_petty_cash_source USING btree (source)`
- `INDEX idx_petty_cash_unit_id USING btree (unit_id)`

</details>

### petty_cash_accounts

Petty cash boxes (per location), their treasury/ledger account and opening amount.

Primary key: `id` · Unique: `location_key`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `location_key` | text | no |  | UQ |  |
| 3 | `name` | text | no |  |  |  |
| 4 | `destination` | text | yes |  |  |  |
| 5 | `treasury_account_code` | text | yes |  |  |  |
| 6 | `opening_amount` | numeric | no | 0 |  |  |
| 7 | `created_by` | integer | yes |  | FK → `staff_users.id` (no action) |  |
| 8 | `created_at` | timestamptz | no | now() |  |  |
| 9 | `account_code` | varchar(12) | yes |  |  |  |

<details><summary>Indexes (1)</summary>

- `UNIQUE INDEX petty_cash_accounts_location_key_key USING btree (location_key)`

</details>

### petty_cash_settings

Settings for petty cash.

Primary key: `id` · Unique: `location`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `location` | varchar(100) | no |  | UQ |  |
| 3 | `opening_balance` | numeric(14,2) | no | 0 |  |  |
| 4 | `updated_at` | timestamptz | yes | now() |  |  |

<details><summary>Indexes (1)</summary>

- `UNIQUE INDEX petty_cash_settings_location_key USING btree (location)`

</details>

### reservation_commission_corrections

Approved corrections to a reservation's commission snapshot (before/after, reason, approver).

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `reservation_id` | integer | no |  | FK → `reservations.id` (no action) |  |
| 3 | `previous` | jsonb | yes |  |  |  |
| 4 | `corrected` | jsonb | no |  |  |  |
| 5 | `reason` | text | no |  |  |  |
| 6 | `corrected_by` | integer | no |  |  |  |
| 7 | `approved_by` | integer | yes |  |  |  |
| 8 | `created_at` | timestamptz | no | now() |  |  |

Other rules (CHECK):
- `CHECK ((length(btrim(reason)) >= 10))`

<details><summary>Indexes (1)</summary>

- `INDEX reservation_commission_corrections_res_idx USING btree (reservation_id)`

</details>

Triggers: `reservation_commission_corrections_append_only` (BEFORE DELETE,INSERT,UPDATE)

### vendor_invoices

Supplier bills: amount, withholding tax, net payable, approval and payment.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `vendor_id` | integer | no |  | FK → `vendors.id` (no action) |  |
| 3 | `invoice_number` | text | yes |  |  |  |
| 4 | `invoice_date` | date | no |  |  |  |
| 5 | `due_date` | date | no |  |  |  |
| 6 | `amount` | numeric(12,2) | no |  |  |  |
| 7 | `wht_amount` | numeric(12,2) | yes | 0 |  |  |
| 8 | `net_payable` | numeric(12,2) | no |  |  |  |
| 9 | `description` | text | yes |  |  |  |
| 10 | `category` | text | yes |  |  |  |
| 11 | `status` | text | no | 'pending'::text |  |  |
| 12 | `approved_by` | integer | yes |  | FK → `staff_users.id` (no action) |  |
| 13 | `approved_at` | timestamptz | yes |  |  |  |
| 14 | `paid_at` | timestamptz | yes |  |  |  |
| 15 | `paid_by` | integer | yes |  | FK → `staff_users.id` (no action) |  |
| 16 | `payment_method` | text | yes |  |  |  |
| 17 | `payment_reference` | text | yes |  |  |  |
| 18 | `expense_id` | integer | yes |  | FK → `expenses.id` (set null) |  |
| 19 | `unit_id` | uuid | yes |  | FK → `units.id` (no action) |  |
| 20 | `notes` | text | yes |  |  |  |
| 21 | `created_by` | integer | yes |  | FK → `staff_users.id` (no action) |  |
| 22 | `created_at` | timestamptz | yes | now() |  |  |
| 23 | `updated_at` | timestamptz | yes | now() |  |  |
| 24 | `paid_from_account` | text | yes |  |  |  |
| 25 | `expense_account` | text | yes |  |  |  |

<details><summary>Indexes (1)</summary>

- `INDEX idx_vendor_invoices_expense USING btree (expense_id) WHERE (expense_id IS NOT NULL)`

</details>

### vendors

Suppliers, with tax id and payment details.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `name` | text | no |  |  |  |
| 3 | `tax_id` | text | yes |  |  |  |
| 4 | `category` | text | yes | 'general'::text |  |  |
| 5 | `payment_terms_days` | integer | yes | 30 |  |  |
| 6 | `contact_name` | text | yes |  |  |  |
| 7 | `contact_phone` | text | yes |  |  |  |
| 8 | `contact_email` | text | yes |  |  |  |
| 9 | `bank_name` | text | yes |  |  |  |
| 10 | `bank_account` | text | yes |  |  |  |
| 11 | `notes` | text | yes |  |  |  |
| 12 | `is_active` | boolean | yes | true |  |  |
| 13 | `wht_rate_pct` | numeric(4,2) | yes | 3 |  |  |
| 14 | `created_by` | integer | yes |  | FK → `staff_users.id` (no action) |  |
| 15 | `created_at` | timestamptz | yes | now() |  |  |
| 16 | `updated_at` | timestamptz | yes | now() |  |  |

---

## Reservations and guest stays (PMS)

Staff-side reservations (the PMS), their operations, cancellations, commissions and refunds.

| Table | Purpose |
|---|---|
| [`guest_outreach`](#guest_outreach) | Messages sent to guests about a reservation (channel, recipient, status). |
| [`guest_reviews`](#guest_reviews) | Reviews collected from guests after a stay (per reservation). |
| [`housekeeping_inspections`](#housekeeping_inspections) | Inspection results for a housekeeping task. |
| [`housekeeping_service_orders`](#housekeeping_service_orders) | Paid housekeeping services sold to clients (amount, period). |
| [`housekeeping_tasks`](#housekeeping_tasks) | Cleaning/check-in/check-out tasks per unit, linked to a reservation or booking. |
| [`maintenance_tickets`](#maintenance_tickets) | Maintenance issues per unit. |
| [`ops_assignment_log`](#ops_assignment_log) | History of operations staff being assigned to reservations or housekeeping tasks. |
| [`ops_custom_bill_requests`](#ops_custom_bill_requests) | Requests by operations to add a custom bill to a reservation, with review. |
| [`ops_reservation_comments`](#ops_reservation_comments) | Operations comments on a reservation. |
| [`reservation_cancel_requests`](#reservation_cancel_requests) | Requests to cancel a reservation, with refund amount/method and the approval chain. |
| [`reservation_commission_review`](#reservation_commission_review) | View: reservations whose commission needs review. |
| [`reservations`](#reservations) | The core PMS reservation: unit, guest, dates, prices and fees, amounts paid, sales person, broker, channel, insurance deposit and refund, operations hand-over, cancellation, and the commission snapshot. |
| [`urgent_calls`](#urgent_calls) | Urgent call-back requests from guests or leads (from the chatbot or inbox). |

### guest_outreach

Messages sent to guests about a reservation (channel, recipient, status).

Primary key: `id` · Unique: `kind` + `reservation_id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `kind` | text | no |  |  | Allowed: `prearrival`, `review_request`, `reengage` |
| 3 | `reservation_id` | integer | no |  | FK → `reservations.id` (cascade) |  |
| 4 | `channel` | text | no | 'email'::text |  |  |
| 5 | `recipient` | text | yes |  |  |  |
| 6 | `status` | text | no | 'sent'::text |  | Allowed: `sent`, `failed`, `skipped` |
| 7 | `error` | text | yes |  |  |  |
| 8 | `created_at` | timestamptz | no | now() |  |  |

<details><summary>Indexes (1)</summary>

- `UNIQUE INDEX guest_outreach_kind_reservation_id_key USING btree (kind, reservation_id)`

</details>

### guest_reviews

Reviews collected from guests after a stay (per reservation).

Primary key: `id` · Unique: `reservation_id`; `token`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `reservation_id` | integer | no |  | FK → `reservations.id` (cascade)<br>UQ |  |
| 3 | `token` | text | no |  | UQ |  |
| 4 | `rating` | smallint | yes |  |  |  |
| 5 | `comment` | text | yes |  |  |  |
| 6 | `requested_at` | timestamptz | no | now() |  |  |
| 7 | `rated_at` | timestamptz | yes |  |  |  |
| 8 | `google_offered` | boolean | no | false |  |  |

Other rules (CHECK):
- `CHECK (((rating >= 1) AND (rating <= 5)))`

<details><summary>Indexes (2)</summary>

- `UNIQUE INDEX guest_reviews_reservation_id_key USING btree (reservation_id)`
- `UNIQUE INDEX guest_reviews_token_key USING btree (token)`

</details>

### housekeeping_inspections

Inspection results for a housekeeping task.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `task_id` | integer | no |  | FK → `housekeeping_tasks.id` (cascade) |  |
| 3 | `result` | varchar(20) | no |  |  | Allowed: `pass`, `fail` |
| 4 | `notes` | text | yes |  |  |  |
| 5 | `inspector_id` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 6 | `created_at` | timestamptz | no | now() |  |  |

<details><summary>Indexes (1)</summary>

- `INDEX housekeeping_inspections_task_idx USING btree (task_id)`

</details>

### housekeeping_service_orders

Paid housekeeping services sold to clients (amount, period).

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `client_name` | varchar(255) | no |  |  |  |
| 3 | `client_phone` | varchar(100) | yes |  |  |  |
| 4 | `unit_number` | text | no |  |  |  |
| 5 | `amount` | numeric(14,2) | no |  |  |  |
| 6 | `period_start` | date | no |  |  |  |
| 7 | `period_end` | date | no |  |  |  |
| 8 | `status` | varchar(40) | no | 'requested'::character varying |  | Allowed: `requested`, `scheduled`, `done`, `cancelled` |
| 9 | `notes` | text | yes |  |  |  |
| 10 | `unit_id` | uuid | yes |  | FK → `units.id` (set null) |  |
| 11 | `created_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 12 | `created_at` | timestamptz | no | now() |  |  |
| 13 | `updated_at` | timestamptz | no | now() |  |  |

Other rules (CHECK):
- `CHECK (((amount)::double precision >= (0)::double precision))`
- `CHECK ((period_end >= period_start))`

<details><summary>Indexes (2)</summary>

- `INDEX housekeeping_service_orders_period_idx USING btree (period_start, period_end)`
- `INDEX housekeeping_service_orders_status_idx USING btree (status)`

</details>

### housekeeping_tasks

Cleaning/check-in/check-out tasks per unit, linked to a reservation or booking.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `reservation_id` | integer | yes |  | FK → `reservations.id` (set null) |  |
| 3 | `unit_id` | uuid | no |  | FK → `units.id` (cascade) |  |
| 4 | `assigned_to` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 5 | `status` | varchar(40) | no | 'pending'::character varying |  | Allowed: `pending`, `accepted`, `in_progress`, `submitted`, `needs_reclean`, `ready`, `cancelled` |
| 6 | `checklist` | jsonb | no | '[]'::jsonb |  |  |
| 7 | `before_photo_urls` | text[] | no | '{}'::text[] |  |  |
| 8 | `after_photo_urls` | text[] | no | '{}'::text[] |  |  |
| 9 | `notes` | text | yes |  |  |  |
| 10 | `arrive_lat` | numeric | yes |  |  |  |
| 11 | `arrive_lng` | numeric | yes |  |  |  |
| 12 | `due_at` | timestamptz | yes |  |  |  |
| 13 | `accepted_at` | timestamptz | yes |  |  |  |
| 14 | `started_at` | timestamptz | yes |  |  |  |
| 15 | `submitted_at` | timestamptz | yes |  |  |  |
| 16 | `ready_at` | timestamptz | yes |  |  |  |
| 17 | `created_at` | timestamptz | no | now() |  |  |
| 18 | `updated_at` | timestamptz | no | now() |  |  |
| 19 | `source` | text | no | 'pre_arrival'::text |  | Allowed: `pre_arrival`, `guest_request`, `manual`, `checkout` |
| 20 | `requested_time` | text | yes |  |  |  |
| 21 | `booking_id` | uuid | yes |  | FK → `bookings.id` (set null) |  |
| 22 | `assigned_at` | timestamptz | yes |  |  |  |
| 23 | `assigned_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 24 | `clean_date` | date | yes |  |  |  |
| 25 | `created_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 26 | `guest_notified_stage` | text | yes |  |  |  |

<details><summary>Indexes (8)</summary>

- `INDEX housekeeping_tasks_assigned_to_idx USING btree (assigned_to)`
- `INDEX housekeeping_tasks_booking_idx USING btree (booking_id)`
- `INDEX housekeeping_tasks_clean_date_idx USING btree (clean_date)`
- `INDEX housekeeping_tasks_due_idx USING btree (due_at)`
- `UNIQUE INDEX housekeeping_tasks_pre_arrival_uidx USING btree (reservation_id) WHERE ((reservation_id IS NOT NULL) AND (source = 'pre_arrival'::text))`
- `INDEX housekeeping_tasks_source_idx USING btree (source)`
- `INDEX housekeeping_tasks_status_idx USING btree (status)`
- `INDEX housekeeping_tasks_unit_idx USING btree (unit_id)`

</details>

### maintenance_tickets

Maintenance issues per unit.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `unit_id` | uuid | no |  | FK → `units.id` (cascade) |  |
| 3 | `title` | text | no |  |  |  |
| 4 | `description` | text | yes |  |  |  |
| 5 | `severity` | varchar(20) | no | 'medium'::character varying |  | Allowed: `low`, `medium`, `high`, `urgent` |
| 6 | `status` | varchar(20) | no | 'open'::character varying |  | Allowed: `open`, `assigned`, `in_progress`, `resolved`, `closed`, `cancelled` |
| 7 | `vendor_name` | text | yes |  |  |  |
| 8 | `cost_amount` | numeric(14,2) | yes | 0 |  |  |
| 9 | `housekeeping_task_id` | integer | yes |  | FK → `housekeeping_tasks.id` (set null) |  |
| 10 | `created_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 11 | `created_at` | timestamptz | no | now() |  |  |
| 12 | `updated_at` | timestamptz | no | now() |  |  |

<details><summary>Indexes (2)</summary>

- `INDEX maintenance_tickets_status_idx USING btree (status)`
- `INDEX maintenance_tickets_unit_idx USING btree (unit_id)`

</details>

### ops_assignment_log

History of operations staff being assigned to reservations or housekeeping tasks.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `reservation_id` | integer | yes |  | FK → `reservations.id` (cascade) |  |
| 3 | `housekeeping_task_id` | integer | yes |  | FK → `housekeeping_tasks.id` (cascade) |  |
| 4 | `kind` | varchar(20) | no |  |  |  |
| 5 | `from_staff_id` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 6 | `to_staff_id` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 7 | `reason` | text | yes |  |  |  |
| 8 | `changed_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 9 | `created_at` | timestamptz | no | now() |  |  |

<details><summary>Indexes (1)</summary>

- `INDEX ops_assignment_log_res_idx USING btree (reservation_id)`

</details>

### ops_custom_bill_requests

Requests by operations to add a custom bill to a reservation, with review.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `reservation_id` | integer | no |  | FK → `reservations.id` (cascade) |  |
| 3 | `requested_by` | integer | no |  | FK → `staff_users.id` (no action) |  |
| 4 | `bill` | jsonb | no |  |  |  |
| 5 | `comment` | text | no |  |  |  |
| 6 | `status` | text | no | 'pending'::text |  | Allowed: `pending`, `approved`, `rejected` |
| 7 | `reviewed_by` | integer | yes |  | FK → `staff_users.id` (no action) |  |
| 8 | `reviewed_at` | timestamptz | yes |  |  |  |
| 9 | `review_note` | text | yes |  |  |  |
| 10 | `created_at` | timestamptz | no | now() |  |  |

<details><summary>Indexes (1)</summary>

- `INDEX ops_custom_bill_requests_res_idx USING btree (reservation_id, created_at DESC)`

</details>

### ops_reservation_comments

Operations comments on a reservation.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `reservation_id` | integer | no |  | FK → `reservations.id` (cascade) |  |
| 3 | `kind` | varchar(20) | no | 'checkin'::character varying |  |  |
| 4 | `comment` | text | no |  |  |  |
| 5 | `created_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 6 | `created_at` | timestamptz | no | now() |  |  |

<details><summary>Indexes (1)</summary>

- `INDEX ops_reservation_comments_res_idx USING btree (reservation_id)`

</details>

### reservation_cancel_requests

Requests to cancel a reservation, with refund amount/method and the approval chain.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `reservation_id` | integer | no |  | FK → `reservations.id` (cascade) |  |
| 3 | `status` | varchar(12) | no | 'pending'::character varying |  | Allowed: `pending`, `approved` |
| 4 | `reason` | text | yes |  |  |  |
| 5 | `requested_choice` | varchar(20) | yes |  |  |  |
| 6 | `requested_refund` | numeric(14,2) | no | 0 |  |  |
| 7 | `collected` | numeric(14,2) | no | 0 |  |  |
| 8 | `requested_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 9 | `requested_at` | timestamptz | no | now() |  |  |
| 10 | `refund_amount` | numeric(14,2) | yes |  |  |  |
| 11 | `treasury_account_code` | varchar(16) | yes |  |  |  |
| 12 | `refund_date` | date | yes |  |  |  |
| 13 | `payment_id` | integer | yes |  | FK → `payments.id` (set null) |  |
| 14 | `decided_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 15 | `decided_at` | timestamptz | yes |  |  |  |
| 16 | `decision_note` | text | yes |  |  |  |
| 17 | `manager_approved_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 18 | `manager_approved_at` | timestamptz | yes |  |  |  |
| 19 | `admin_approved_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 20 | `admin_approved_at` | timestamptz | yes |  |  |  |

<details><summary>Indexes (2)</summary>

- `UNIQUE INDEX reservation_cancel_requests_open_uidx USING btree (reservation_id) WHERE ((status)::text = 'pending'::text)`
- `INDEX reservation_cancel_requests_status_idx USING btree (status, requested_at)`

</details>

### reservation_commission_review

_View._ View: reservations whose commission needs review.

Primary key: —

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `reservation_id` | integer | yes |  |  |  |
| 2 | `status` | varchar(50) | yes |  |  |  |
| 3 | `check_in` | date | yes |  |  |  |
| 4 | `check_out` | date | yes |  |  |  |
| 5 | `unit_id` | uuid | yes |  |  |  |
| 6 | `sales_person_id` | integer | yes |  |  |  |
| 7 | `commission_snapshot_status` | text | yes |  |  |  |
| 8 | `review_reason` | text | yes |  |  |  |

### reservations

The core PMS reservation: unit, guest, dates, prices and fees, amounts paid, sales person, broker, channel, insurance deposit and refund, operations hand-over, cancellation, and the commission snapshot.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `unit_id` | uuid | no |  | FK → `units.id` (no action) |  |
| 3 | `booking_id` | uuid | yes |  | FK → `bookings.id` (no action) |  |
| 4 | `guest_name` | varchar(255) | no |  |  |  |
| 5 | `guest_email` | varchar(255) | yes |  |  |  |
| 6 | `guest_phone` | varchar(100) | yes |  |  |  |
| 7 | `guest_nationality` | varchar(100) | yes |  |  |  |
| 8 | `check_in` | date | no |  |  |  |
| 9 | `check_out` | date | no |  |  |  |
| 10 | `nights` | integer | no |  |  |  |
| 11 | `total_amount` | numeric(14,2) | no |  |  |  |
| 12 | `amount_paid` | numeric(14,2) | yes | 0 |  |  |
| 13 | `payment_status` | varchar(50) | yes | 'pending'::character varying |  | Allowed: `pending`, `partial`, `paid` |
| 14 | `booking_source` | varchar(255) | yes |  |  |  |
| 15 | `sales_person_id` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 16 | `is_owner_reservation` | integer | yes | 0 |  |  |
| 17 | `transfer_proof_path` | text | yes |  |  |  |
| 18 | `transfer_proof_name` | text | yes |  |  |  |
| 19 | `status` | varchar(50) | yes | 'confirmed'::character varying |  | Allowed: `confirmed`, `cancelled`, `checked_in`, `checked_out`, `pending` |
| 20 | `notes` | text | yes |  |  |  |
| 21 | `hold_expires_at` | timestamptz | yes |  |  |  |
| 22 | `created_by` | integer | no |  | FK → `staff_users.id` (no action) |  |
| 23 | `created_at` | timestamptz | yes | now() |  |  |
| 24 | `updated_at` | timestamptz | yes | now() |  |  |
| 25 | `id_photo_urls` | text[] | no | '{}'::text[] |  |  |
| 26 | `price_per_night` | numeric(14,2) | yes | 0 |  |  |
| 27 | `housekeeping_fees` | numeric(14,2) | yes | 0 |  |  |
| 28 | `insurance` | numeric(14,2) | yes | 0 |  |  |
| 29 | `down_payment` | real | yes | 0 |  |  |
| 30 | `utilities_amount` | numeric(14,2) | yes | 0 |  |  |
| 31 | `utilities_cost_override` | numeric(14,2) | yes |  |  |  |
| 32 | `broker_name` | text | yes |  |  |  |
| 33 | `broker_amount_per_night` | numeric(14,2) | yes | 0 |  |  |
| 34 | `broker_total` | numeric(14,2) | yes | 0 |  |  |
| 35 | `owner_collected_type` | varchar(20) | yes |  |  |  |
| 36 | `owner_collected_amount` | numeric(14,2) | yes | 0 |  |  |
| 37 | `payment_method` | varchar(50) | yes |  |  | Allowed: `cash`, `instapay`, `bank_transfer`, `credit_card`, `online`, `paymob_card`, `other` |
| 38 | `adults` | integer | no | 0 |  |  |
| 39 | `children` | integer | no | 0 |  |  |
| 40 | `nanny_count` | integer | no | 0 |  | Nanny guests — excluded from beach access counts |
| 41 | `sales_label` | text | yes |  |  |  |
| 42 | `ops_money_collected` | integer | no | 0 |  |  |
| 43 | `ops_money_collected_at` | timestamptz | yes |  |  |  |
| 44 | `ops_money_collected_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 45 | `ops_money_collected_amount` | numeric(14,2) | yes | 0 |  |  |
| 46 | `ops_handed_over` | integer | no | 0 |  |  |
| 47 | `ops_handed_over_at` | timestamptz | yes |  |  |  |
| 48 | `ops_handed_over_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 49 | `ops_assigned_to` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 50 | `ops_assigned_at` | timestamptz | yes |  |  |  |
| 51 | `ops_assigned_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 52 | `beach_access_fees` | numeric(12,2) | yes | 0 |  | Actual beach / access cards amount for this stay (not recomputed from unit rates). |
| 53 | `ops_handover_comment` | text | yes |  |  |  |
| 54 | `ops_handover_comment_at` | timestamptz | yes |  |  |  |
| 55 | `ops_handover_comment_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 56 | `ops_comment_reviewed` | integer | no | 0 |  |  |
| 57 | `ops_comment_reviewed_at` | timestamptz | yes |  |  |  |
| 58 | `ops_comment_reviewed_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 59 | `insurance_refund_status` | varchar(20) | yes |  |  | null/pending = not settled; refunded \| partial \| forfeited once settled at checkout |
| 60 | `insurance_refunded_amount` | numeric(14,2) | yes | 0 |  |  |
| 61 | `insurance_damage_amount` | numeric(14,2) | yes | 0 |  |  |
| 62 | `insurance_refunded_at` | timestamptz | yes |  |  |  |
| 63 | `insurance_refund_method` | varchar(40) | yes |  |  |  |
| 64 | `insurance_refund_notes` | text | yes |  |  |  |
| 65 | `insurance_refunded_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 66 | `or_notified_owner` | boolean | no | false |  |  |
| 67 | `or_ids_collected` | boolean | no | false |  |  |
| 68 | `or_permissions_done` | boolean | no | false |  |  |
| 69 | `channel_commission_amount` | numeric(12,2) | yes |  |  |  |
| 70 | `channel_commission_pct` | numeric(8,4) | yes |  |  |  |
| 71 | `external_reservation_id` | text | yes |  |  |  |
| 72 | `channel_connection_id` | uuid | yes |  | FK → `channel_connections.id` (set null) |  |
| 73 | `broker_phone` | varchar(50) | yes |  |  |  |
| 74 | `payment_method_note` | text | yes |  |  |  |
| 75 | `ops_checkout_assigned_to` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 76 | `ops_checkout_assigned_at` | timestamptz | yes |  |  |  |
| 77 | `ops_checkout_assigned_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 78 | `ops_cancelled_at` | timestamptz | yes |  |  |  |
| 79 | `ops_cancelled_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 80 | `ops_cancel_comment` | text | yes |  |  |  |
| 81 | `ops_cancel_refund_amount` | numeric(12,2) | yes |  |  |  |
| 82 | `ops_cancel_refund_method` | varchar(30) | yes |  |  |  |
| 83 | `ops_adjust_amount` | numeric(12,2) | yes |  |  |  |
| 84 | `ops_adjust_comment` | text | yes |  |  |  |
| 85 | `ops_adjust_at` | timestamptz | yes |  |  |  |
| 86 | `ops_adjust_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 87 | `insurance_damage_photo_urls` | text[] | no | '{}'::text[] |  |  |
| 88 | `insurance_damage_share_status` | varchar(20) | yes |  |  |  |
| 89 | `insurance_damage_share_reviewed_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 90 | `insurance_damage_share_reviewed_at` | timestamptz | yes |  |  |  |
| 91 | `utilities_custom` | boolean | no | false |  |  |
| 92 | `currency` | varchar(3) | no | 'EGP'::character varying |  | Currency the guest was quoted in (EGP or USD). Money columns on the reservation and its payments are recorded in EGP; exchange_rate converts. · Allowed: `EGP`, `USD` |
| 93 | `exchange_rate` | numeric(12,4) | yes |  |  | EGP per USD used for this reservation (USD reservations). |
| 94 | `bank_account` | varchar(10) | yes |  |  | Allowed: `adib`, `cib` |
| 95 | `insurance_refund_bank_account` | varchar(10) | yes |  |  | Allowed: `adib`, `cib` |
| 96 | `insurance_adjust_photo_urls` | text[] | no | '{}'::text[] |  |  |
| 97 | `insurance_refund_treasury_code` | varchar(16) | yes |  |  |  |
| 98 | `service_fees` | numeric(12,2) | no | 0 |  |  |
| 99 | `service_fee_percent` | numeric(5,2) | yes |  |  |  |
| 100 | `written_off_amount` | numeric(12,2) | no | 0 |  |  |
| 101 | `checked_out_at` | timestamptz | yes |  |  |  |
| 102 | `checked_out_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 103 | `commission_snapshot` | jsonb | yes |  |  | Company / owner / agent commission split frozen when the reservation was confirmed (JSON). Corrections: reservation_commission_corrections. |
| 104 | `commission_snapshot_at` | timestamptz | yes |  |  |  |
| 105 | `commission_snapshot_status` | text | yes |  |  | Allowed: `captured`, `needs_review`, `corrected` |
| 106 | `commission_review_reason` | text | yes |  |  |  |

<details><summary>Indexes (6)</summary>

- `INDEX idx_reservations_booking_source USING btree (lower(TRIM(BOTH FROM booking_source)))`
- `UNIQUE INDEX idx_reservations_external_channel USING btree (channel_connection_id, external_reservation_id) WHERE ((external_reservation_id IS NOT NULL) AND (channel_connection_id IS NOT NULL))`
- `INDEX idx_reservations_insurance_refund_due USING btree (check_out) WHERE ((COALESCE((insurance)::real, (0)::real) > (0)::double precision) AND ((insurance_refund_status IS NULL) OR ((insurance_refund_status)::text = 'pending'::text)))`
- `INDEX idx_reservations_ops_handover_comment USING btree (ops_handover_comment_at DESC NULLS LAST) WHERE ((ops_handover_comment IS NOT NULL) AND (btrim(ops_handover_comment) <> ''::text))`
- `INDEX idx_reservations_unit_dates USING btree (unit_id, check_in, check_out)`
- `INDEX reservations_ops_assigned_to_idx USING btree (ops_assigned_to)`

</details>

Triggers: `reservations_commission_snapshot` (BEFORE INSERT,UPDATE)

### urgent_calls

Urgent call-back requests from guests or leads (from the chatbot or inbox).

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `name` | text | no |  |  |  |
| 3 | `phone` | text | no |  |  |  |
| 4 | `notes` | text | yes |  |  |  |
| 5 | `source` | text | no | 'chatbot'::text |  |  |
| 6 | `channel_kind` | text | yes |  |  |  |
| 7 | `chatbot_session_id` | integer | yes |  | link → `chatbot_sessions.id` (not enforced) |  |
| 8 | `inbox_conversation_id` | integer | yes |  | link → `inbox_conversations.id` (not enforced) |  |
| 9 | `status` | text | no | 'open'::text |  | Allowed: `open`, `called`, `done` |
| 10 | `outcome` | text | yes |  |  |  |
| 11 | `created_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 12 | `handled_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 13 | `handled_at` | timestamptz | yes |  |  |  |
| 14 | `created_at` | timestamptz | no | now() |  |  |
| 15 | `updated_at` | timestamptz | no | now() |  |  |

<details><summary>Indexes (1)</summary>

- `INDEX urgent_calls_status_idx USING btree (status, created_at DESC)`

</details>

---

## Units, projects and pricing

The apartments/villas, their projects (compounds), nightly prices, blocked dates, offers and promo codes, inspections and maintenance.

| Table | Purpose |
|---|---|
| [`location_projects`](#location_projects) | Projects/compounds per destination, with facilities, minimum nights, beach-access fee rules, house rules and address. |
| [`offers`](#offers) | Discount offers (percentage, which units/projects/destinations, dates). |
| [`price_change_log`](#price_change_log) | History of unit price changes. |
| [`pricing_recommendations`](#pricing_recommendations) | Suggested prices for a unit or acquisition lead. |
| [`promo_code_redemptions`](#promo_code_redemptions) | Each use of a promo code on a booking. |
| [`promo_codes`](#promo_codes) | Promo codes (discount type/amount, limits, dates). |
| [`unit_blocked_dates`](#unit_blocked_dates) | Dates a unit is blocked. Keyed by wp_post_id, not units.id. |
| [`unit_daily_prices`](#unit_daily_prices) | Nightly price per unit and date. Keyed by wp_post_id (the old WordPress id), not units.id. |
| [`unit_inspections`](#unit_inspections) | Unit inspection assignments with checklist, video and approval. |
| [`units`](#units) | The apartments/villas: identity (uuid id, plus wp_post_id from the old WordPress site), location/project, capacity, descriptions, seasonal price fields, fees, and listing settings. |

### location_projects

Projects/compounds per destination, with facilities, minimum nights, beach-access fee rules, house rules and address.

Primary key: `id` · Unique: `normalized_destination` + `normalized_name`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | uuid | no | gen_random_uuid() | PK |  |
| 2 | `destination` | text | no |  |  |  |
| 3 | `name` | text | no |  |  |  |
| 4 | `normalized_destination` | text | no |  |  |  |
| 5 | `normalized_name` | text | no |  |  |  |
| 6 | `image_url` | text | yes |  |  |  |
| 7 | `sort_order` | integer | no | 0 |  |  |
| 8 | `created_at` | timestamptz | no | now() |  |  |
| 9 | `updated_at` | timestamptz | no | now() |  |  |
| 10 | `facilities` | text[] | no | '{}'::text[] |  |  |
| 11 | `min_nights` | integer | no | 4 |  |  |
| 12 | `beach_access_enabled` | boolean | no | false |  | When false, units in this project charge no beach access fee. |
| 13 | `beach_access_mode` | text | no | 'none'::text |  | none \| per_guest \| flat \| free \| gaia_tiers · Allowed: `none`, `per_guest`, `flat`, `free`, `gaia_tiers` |
| 14 | `beach_access_adult_egp` | numeric(12,2) | yes |  |  |  |
| 15 | `beach_access_extra_egp` | numeric(12,2) | yes |  |  |  |
| 16 | `beach_access_days` | integer | yes |  |  |  |
| 17 | `beach_access_flat_egp` | numeric(12,2) | yes |  |  |  |
| 18 | `beach_access_flat_studio_egp` | numeric(12,2) | yes |  |  |  |
| 19 | `rules` | text | yes |  |  |  |
| 20 | `rules_ar` | text | yes |  |  |  |
| 21 | `location_url` | text | yes |  |  |  |
| 22 | `address` | text | yes |  |  |  |

Other rules (CHECK):
- `CHECK ((min_nights >= 1))`

<details><summary>Indexes (2)</summary>

- `UNIQUE INDEX location_projects_dest_name_uq USING btree (normalized_destination, normalized_name)`
- `INDEX location_projects_destination_idx USING btree (normalized_destination)`

</details>

### offers

Discount offers (percentage, which units/projects/destinations, dates).

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `name` | text | no |  |  |  |
| 3 | `name_ar` | text | yes |  |  |  |
| 4 | `description` | text | yes |  |  |  |
| 5 | `description_ar` | text | yes |  |  |  |
| 6 | `discount_percent` | numeric | no |  |  |  |
| 7 | `unit_ids` | uuid[] | no | '{}'::uuid[] |  |  |
| 8 | `projects` | text[] | no | '{}'::text[] |  |  |
| 9 | `destinations` | text[] | no | '{}'::text[] |  |  |
| 10 | `starts_on` | date | yes |  |  |  |
| 11 | `ends_on` | date | yes |  |  |  |
| 12 | `show_popup` | boolean | no | true |  |  |
| 13 | `image_url` | text | yes |  |  |  |
| 14 | `active` | boolean | no | true |  |  |
| 15 | `created_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 16 | `created_at` | timestamptz | no | now() |  |  |
| 17 | `updated_at` | timestamptz | no | now() |  |  |

Other rules (CHECK):
- `CHECK (((discount_percent > (0)::numeric) AND (discount_percent < (100)::numeric)))`

<details><summary>Indexes (1)</summary>

- `INDEX offers_active_idx USING btree (active, starts_on, ends_on)`

</details>

### price_change_log

History of unit price changes.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `unit_id` | uuid | no |  | FK → `units.id` (cascade) |  |
| 3 | `price_date` | date | no |  |  |  |
| 4 | `old_price` | numeric(14,2) | yes |  |  |  |
| 5 | `new_price` | numeric(14,2) | yes |  |  |  |
| 6 | `currency` | text | no | 'EGP'::text |  |  |
| 7 | `source` | text | yes |  |  |  |
| 8 | `reason` | text | yes |  |  |  |
| 9 | `actor_id` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 10 | `created_at` | timestamptz | no | now() |  |  |

<details><summary>Indexes (1)</summary>

- `INDEX price_change_log_unit_date_idx USING btree (unit_id, price_date DESC)`

</details>

### pricing_recommendations

Suggested prices for a unit or acquisition lead.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `unit_id` | uuid | yes |  | FK → `units.id` (cascade) |  |
| 3 | `lead_id` | integer | yes |  | FK → `acquisition_leads.id` (cascade) |  |
| 4 | `base_price` | numeric(14,2) | yes |  |  |  |
| 5 | `weekday_price` | numeric(14,2) | yes |  |  |  |
| 6 | `weekend_price` | numeric(14,2) | yes |  |  |  |
| 7 | `peak_price` | numeric(14,2) | yes |  |  |  |
| 8 | `floor_price` | numeric(14,2) | yes |  |  |  |
| 9 | `ceiling_price` | numeric(14,2) | yes |  |  |  |
| 10 | `confidence` | numeric(4,2) | yes | 0 |  |  |
| 11 | `reasoning` | jsonb | no | '{}'::jsonb |  |  |
| 12 | `status` | varchar(20) | no | 'draft'::character varying |  | Allowed: `draft`, `presented`, `accepted`, `rejected`, `superseded` |
| 13 | `created_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 14 | `created_at` | timestamptz | no | now() |  |  |
| 15 | `updated_at` | timestamptz | no | now() |  |  |

Other rules (CHECK):
- `CHECK (((unit_id IS NOT NULL) OR (lead_id IS NOT NULL)))`

<details><summary>Indexes (1)</summary>

- `INDEX pricing_recommendations_unit_idx USING btree (unit_id)`

</details>

### promo_code_redemptions

Each use of a promo code on a booking.

Primary key: `id` · Unique: `promo_code_id` + `guest_key`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | uuid | no | gen_random_uuid() | PK |  |
| 2 | `promo_code_id` | uuid | no |  | FK → `promo_codes.id` (cascade) |  |
| 3 | `guest_key` | text | no |  |  |  |
| 4 | `guest_email` | text | yes |  |  |  |
| 5 | `guest_phone` | text | yes |  |  |  |
| 6 | `guest_id` | uuid | yes |  | link → `profiles.id` (not enforced) |  |
| 7 | `booking_id` | uuid | yes |  | FK → `bookings.id` (set null) |  |
| 8 | `discount_amount` | integer | yes |  |  |  |
| 9 | `created_at` | timestamptz | no | now() |  |  |

<details><summary>Indexes (3)</summary>

- `INDEX idx_promo_code_redemptions_guest USING btree (guest_key)`
- `INDEX idx_promo_code_redemptions_promo USING btree (promo_code_id, created_at DESC)`
- `UNIQUE INDEX promo_code_redemptions_once_per_guest USING btree (promo_code_id, guest_key)`

</details>

### promo_codes

Promo codes (discount type/amount, limits, dates).

Primary key: `id` · Unique: `code`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | uuid | no | gen_random_uuid() | PK |  |
| 2 | `code` | text | no |  | UQ |  |
| 3 | `discount_percent` | numeric | yes |  |  |  |
| 4 | `discount_amount` | integer | yes |  |  |  |
| 5 | `active` | boolean | no | true |  |  |
| 6 | `expires_at` | timestamptz | yes |  |  |  |
| 7 | `max_uses` | integer | yes |  |  |  |
| 8 | `used_count` | integer | no | 0 |  |  |
| 9 | `created_at` | timestamptz | no | now() |  |  |
| 10 | `description` | text | yes |  |  |  |
| 11 | `once_per_guest` | boolean | no | true |  |  |
| 12 | `updated_at` | timestamptz | no | now() |  |  |
| 13 | `sales_person_id` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 14 | `unit_ids` | uuid[] | no | '{}'::uuid[] |  |  |
| 15 | `projects` | text[] | no | '{}'::text[] |  |  |
| 16 | `destinations` | text[] | no | '{}'::text[] |  |  |

<details><summary>Indexes (1)</summary>

- `UNIQUE INDEX promo_codes_code_key USING btree (code)`

</details>

### unit_blocked_dates

Dates a unit is blocked. Keyed by wp_post_id, not units.id.

Primary key: `wp_post_id` + `date`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `wp_post_id` | bigint | no |  | PK<br>link → `units.wp_post_id` (not enforced) | The unit, by units.wp_post_id (not units.id). |
| 2 | `date` | date | no |  | PK |  |
| 3 | `source` | text | no | 'manual'::text |  |  |
| 4 | `updated_at` | timestamptz | no | now() |  |  |

### unit_daily_prices

Nightly price per unit and date. Keyed by wp_post_id (the old WordPress id), not units.id.

Primary key: `wp_post_id` + `date`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `wp_post_id` | bigint | no |  | PK<br>link → `units.wp_post_id` (not enforced) | The unit, by units.wp_post_id (not units.id). |
| 2 | `date` | date | no |  | PK |  |
| 3 | `price` | integer | no |  |  |  |
| 4 | `currency` | text | no | 'EGP'::text |  | Allowed: `EGP`, `USD` |
| 5 | `source` | text | no |  |  |  |
| 6 | `updated_at` | timestamptz | no | now() |  |  |

Other rules (CHECK):
- `CHECK ((price > 0))`

<details><summary>Indexes (1)</summary>

- `INDEX idx_unit_daily_prices_date USING btree (date)`

</details>

### unit_inspections

Unit inspection assignments with checklist, video and approval.

Primary key: `id` · Unique: `unit_id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `unit_id` | uuid | no |  | FK → `units.id` (cascade)<br>UQ |  |
| 3 | `status` | varchar(32) | no | 'assigned'::character varying |  | Allowed: `assigned`, `checklist_submitted`, `checklist_approved`, `completed` |
| 4 | `assigned_to` | integer | yes |  | FK → `staff_users.id` (no action) |  |
| 5 | `assigned_by` | integer | yes |  | FK → `staff_users.id` (no action) |  |
| 6 | `assigned_at` | timestamptz | yes |  |  |  |
| 7 | `checklist` | jsonb | no | '[]'::jsonb |  | Array of {id, label, added_by: agent\|manager, result: ok\|issue\|null, note} |
| 8 | `checklist_submitted_at` | timestamptz | yes |  |  |  |
| 9 | `checklist_approved_by` | integer | yes |  | FK → `staff_users.id` (no action) |  |
| 10 | `checklist_approved_at` | timestamptz | yes |  |  |  |
| 11 | `manager_note` | text | yes |  |  |  |
| 12 | `video_url` | text | yes |  |  |  |
| 13 | `video_public_id` | text | yes |  |  |  |
| 14 | `agent_notes` | text | yes |  |  |  |
| 15 | `completed_by` | integer | yes |  | FK → `staff_users.id` (no action) |  |
| 16 | `completed_at` | timestamptz | yes |  |  |  |
| 17 | `created_at` | timestamptz | no | now() |  |  |
| 18 | `updated_at` | timestamptz | no | now() |  |  |

<details><summary>Indexes (3)</summary>

- `INDEX unit_inspections_assigned_to_idx USING btree (assigned_to)`
- `INDEX unit_inspections_status_idx USING btree (status)`
- `UNIQUE INDEX unit_inspections_unit_id_key USING btree (unit_id)`

</details>

### units

The apartments/villas: identity (uuid id, plus wp_post_id from the old WordPress site), location/project, capacity, descriptions, seasonal price fields, fees, and listing settings.

Primary key: `id` · Unique: `slug`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | uuid | no | gen_random_uuid() | PK |  |
| 2 | `created_at` | timestamptz | no | now() |  |  |
| 3 | `updated_at` | timestamptz | no | now() |  |  |
| 4 | `slug` | text | no |  | UQ |  |
| 5 | `title` | text | no |  |  |  |
| 6 | `status` | text | no | 'draft'::text |  | Allowed: `draft`, `published` |
| 7 | `source` | text | no | 'soul'::text |  | Allowed: `soul`, `manual` |
| 8 | `source_code` | text | yes |  |  |  |
| 9 | `source_unit` | text | yes |  |  |  |
| 10 | `source_url` | text | yes |  |  |  |
| 11 | `compound` | text | no |  |  |  |
| 12 | `area` | text | no | 'North Coast'::text |  |  |
| 13 | `city` | text | yes | 'Egypt'::text |  |  |
| 14 | `lat` | numeric | yes |  |  |  |
| 15 | `lng` | numeric | yes |  |  |  |
| 16 | `view` | text | yes |  |  |  |
| 17 | `floor` | text | yes |  |  |  |
| 18 | `property_type` | text | yes |  |  |  |
| 19 | `beds` | integer | no |  |  |  |
| 20 | `baths` | integer | no |  |  |  |
| 21 | `guests` | integer | no |  |  |  |
| 22 | `size_m2` | integer | yes |  |  | Unit area in m² — required for sale listings |
| 23 | `cover_url` | text | yes |  |  |  |
| 24 | `photo_urls` | text[] | no | '{}'::text[] |  |  |
| 25 | `short_description` | text | yes |  |  |  |
| 26 | `the_property` | text | yes |  |  |  |
| 27 | `guest_access` | text | yes |  |  |  |
| 28 | `neighborhood` | text | yes |  |  |  |
| 29 | `getting_around` | text | yes |  |  |  |
| 30 | `other_details` | text | yes |  |  |  |
| 31 | `amenities` | text[] | no | '{}'::text[] |  |  |
| 32 | `price_eid_adha` | integer | yes |  |  |  |
| 33 | `price_june` | integer | yes |  |  |  |
| 34 | `price_june_first_half` | integer | yes |  |  |  |
| 35 | `price_june_second_half` | integer | yes |  |  |  |
| 36 | `price_july` | integer | yes |  |  |  |
| 37 | `price_july_first_half` | integer | yes |  |  |  |
| 38 | `price_july_second_half` | integer | yes |  |  |  |
| 39 | `price_july_august` | integer | yes |  |  |  |
| 40 | `price_august` | integer | yes |  |  |  |
| 41 | `price_september` | integer | yes |  |  |  |
| 42 | `price_september_first_half` | integer | yes |  |  |  |
| 43 | `price_september_second_half` | integer | yes |  |  |  |
| 44 | `price_fallback` | integer | yes |  |  |  |
| 45 | `cleaning_fee_egp` | integer | yes |  |  |  |
| 46 | `access_card_count_included` | integer | yes |  |  |  |
| 47 | `access_fee_per_adult_egp` | integer | yes |  |  |  |
| 48 | `access_fee_per_teen_egp` | integer | yes |  |  |  |
| 49 | `service_fee_percent` | numeric | yes | 0 |  |  |
| 50 | `security_deposit_egp` | integer | yes |  |  |  |
| 52 | `wp_post_id` | integer | yes |  |  | Id of the unit on the old WordPress site. unit_daily_prices, unit_blocked_dates and website listings (listing_wp_id) still use it. |
| 53 | `notes` | text | yes |  |  |  |
| 54 | `price_currency` | text | no | 'EGP'::text |  | Allowed: `EGP`, `USD` |
| 55 | `last_scrape_at` | timestamptz | yes |  |  |  |
| 56 | `last_scrape_status` | text | yes |  |  | Allowed: `ok`, `failed`, `aborted`, `archived`, `monthly` |
| 57 | `consecutive_scrape_failures` | integer | no | 0 |  |  |
| 58 | `last_failure_reason` | text | yes |  |  |  |
| 59 | `last_failure_at` | timestamptz | yes |  |  |  |
| 60 | `consecutive_missing_from_discovery` | integer | no | 0 |  |  |
| 61 | `featured` | boolean | no | false |  |  |
| 62 | `pricing_model` | text | no | 'nightly'::text |  | Allowed: `nightly`, `monthly` |
| 63 | `min_nights` | integer | yes |  |  | Minimum stay. Synced from the project for rent units; set per unit for long_term units |
| 64 | `internal_code` | text | yes |  |  |  |
| 65 | `boutique_featured` | boolean | yes | false |  |  |
| 66 | `operator_unit_code` | text | yes |  |  |  |
| 67 | `owner_name` | text | yes |  |  |  |
| 68 | `owner_email` | text | yes |  |  |  |
| 69 | `owner_phone` | text | yes |  |  |  |
| 70 | `company_commission_pct` | real | yes | 20 |  |  |
| 71 | `company_commission_owner_pct` | real | yes | 10 |  |  |
| 72 | `commission_mode` | varchar(10) | yes | 'A'::character varying |  |  |
| 73 | `commission_tenant_pct` | real | yes | 0 |  |  |
| 74 | `utilities_cost` | numeric(14,2) | yes | 0 |  |  |
| 75 | `ops_status` | varchar(50) | yes | 'available'::character varying |  | Allowed: `available`, `occupied`, `needs_cleaning`, `maintenance` |
| 76 | `unit_number` | text | yes |  |  |  |
| 77 | `project` | text | yes |  |  |  |
| 78 | `created_by_staff` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 79 | `location_link` | text | yes |  |  |  |
| 80 | `facilities` | text[] | no | '{}'::text[] |  |  |
| 81 | `average_rating` | numeric(3,2) | no | 0 |  |  |
| 82 | `review_count` | integer | no | 0 |  |  |
| 83 | `is_comparable` | boolean | no | false |  |  |
| 84 | `listing_type` | varchar(16) | no | 'rent'::character varying |  | rent = short-stay inventory (bookable online); long_term = long-term rental (inquiry only, own min stay) · Allowed: `rent`, `long_term` |
| 85 | `has_nanny_room` | boolean | no | false |  | Optional nanny room; capacity = beds*2+1 when true (studio still 2) |
| 86 | `disable_automatic_reservations` | boolean | no | false |  | When true, guest site hides Reserve and blocks checkout/quote; WhatsApp inquiry only. |
| 87 | `price_monthly_egp` | numeric(12,2) | yes |  |  | Monthly rent shown on the guest site for long_term units |
| 88 | `display_order` | integer | yes |  |  |  |

<details><summary>Indexes (8)</summary>

- `INDEX idx_units_area_display_order USING btree (area, display_order)`
- `INDEX idx_units_compound USING btree (compound)`
- `INDEX idx_units_featured USING btree (featured) WHERE (featured = true)`
- `INDEX idx_units_listing_type USING btree (listing_type)`
- `INDEX idx_units_status USING btree (status)`
- `INDEX units_comparable_idx USING btree (is_comparable) WHERE (is_comparable = true)`
- `UNIQUE INDEX units_slug_key USING btree (slug)`
- `UNIQUE INDEX units_wp_post_id_uidx USING btree (wp_post_id) WHERE (wp_post_id IS NOT NULL)`

</details>

Triggers: `trg_units_ensure_wp_post_id` (BEFORE UPDATE,INSERT)

---

## Channel manager (OTAs)

Connections to booking channels, unit mappings, sync logs and channel messages.

| Table | Purpose |
|---|---|
| [`channel_connections`](#channel_connections) | A connection to a booking channel (e.g. Airbnb/Booking via a channel manager). |
| [`channel_message_threads`](#channel_message_threads) | Guest message threads coming from a channel. |
| [`channel_messages`](#channel_messages) | Messages within a channel thread. |
| [`channel_sync_logs`](#channel_sync_logs) | Log of availability/price syncs with channels. |
| [`channel_unit_mappings`](#channel_unit_mappings) | Which unit is which listing/room type/rate plan on a channel. |

### channel_connections

A connection to a booking channel (e.g. Airbnb/Booking via a channel manager).

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | uuid | no | gen_random_uuid() | PK |  |
| 2 | `provider_key` | text | no |  |  |  |
| 3 | `connection_type` | text | no |  |  |  |
| 4 | `display_name` | text | yes |  |  |  |
| 5 | `credentials` | jsonb | no | '{}'::jsonb |  |  |
| 6 | `config` | jsonb | no | '{}'::jsonb |  |  |
| 7 | `enabled` | boolean | no | true |  |  |
| 8 | `sync_enabled` | boolean | no | true |  |  |
| 9 | `sync_status` | text | no | 'disconnected'::text |  | Allowed: `connected`, `syncing`, `failed`, `disconnected` |
| 10 | `last_sync_at` | timestamptz | yes |  |  |  |
| 11 | `last_sync_error` | text | yes |  |  |  |
| 12 | `created_at` | timestamptz | no | now() |  |  |
| 13 | `updated_at` | timestamptz | no | now() |  |  |

Other rules (CHECK):
- `CHECK ((connection_type = 'api'::text))`

<details><summary>Indexes (1)</summary>

- `INDEX idx_channel_connections_provider USING btree (provider_key)`

</details>

### channel_message_threads

Guest message threads coming from a channel.

Primary key: `id` · Unique: `connection_id` + `external_thread_id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | uuid | no | gen_random_uuid() | PK |  |
| 2 | `connection_id` | uuid | no |  | FK → `channel_connections.id` (cascade) |  |
| 3 | `external_thread_id` | text | no |  |  |  |
| 4 | `unit_id` | uuid | yes |  | FK → `units.id` (set null) |  |
| 5 | `reservation_id` | integer | yes |  | FK → `reservations.id` (set null) |  |
| 6 | `guest_name` | text | yes |  |  |  |
| 7 | `guest_email` | text | yes |  |  |  |
| 8 | `subject` | text | yes |  |  |  |
| 9 | `status` | text | no | 'open'::text |  | Allowed: `open`, `closed`, `archived` |
| 10 | `last_message_at` | timestamptz | yes |  |  |  |
| 11 | `unread_count` | integer | no | 0 |  |  |
| 12 | `metadata` | jsonb | no | '{}'::jsonb |  |  |
| 13 | `created_at` | timestamptz | no | now() |  |  |
| 14 | `updated_at` | timestamptz | no | now() |  |  |

<details><summary>Indexes (2)</summary>

- `UNIQUE INDEX channel_message_threads_connection_id_external_thread_id_key USING btree (connection_id, external_thread_id)`
- `INDEX idx_channel_message_threads_last USING btree (last_message_at DESC NULLS LAST)`

</details>

### channel_messages

Messages within a channel thread.

Primary key: `id` · Unique: `thread_id` + `external_message_id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | uuid | no | gen_random_uuid() | PK |  |
| 2 | `thread_id` | uuid | no |  | FK → `channel_message_threads.id` (cascade) |  |
| 3 | `external_message_id` | text | yes |  |  |  |
| 4 | `direction` | text | no |  |  | Allowed: `inbound`, `outbound` |
| 5 | `body` | text | no |  |  |  |
| 6 | `sender_name` | text | yes |  |  |  |
| 7 | `sent_at` | timestamptz | no | now() |  |  |
| 8 | `delivered_at` | timestamptz | yes |  |  |  |
| 9 | `metadata` | jsonb | no | '{}'::jsonb |  |  |
| 10 | `created_at` | timestamptz | no | now() |  |  |

<details><summary>Indexes (2)</summary>

- `UNIQUE INDEX channel_messages_thread_id_external_message_id_key USING btree (thread_id, external_message_id)`
- `INDEX idx_channel_messages_thread USING btree (thread_id, sent_at)`

</details>

### channel_sync_logs

Log of availability/price syncs with channels.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | uuid | no | gen_random_uuid() | PK |  |
| 2 | `connection_id` | uuid | yes |  | FK → `channel_connections.id` (set null) |  |
| 4 | `unit_id` | uuid | yes |  | FK → `units.id` (set null) |  |
| 5 | `provider_key` | text | no |  |  |  |
| 6 | `direction` | text | no |  |  | Allowed: `inbound`, `outbound`, `internal` |
| 7 | `operation` | text | no |  |  |  |
| 8 | `status` | text | no |  |  | Allowed: `success`, `error`, `partial`, `skipped` |
| 9 | `message` | text | yes |  |  |  |
| 10 | `details` | jsonb | no | '{}'::jsonb |  |  |
| 11 | `created_at` | timestamptz | no | now() |  |  |

<details><summary>Indexes (2)</summary>

- `INDEX idx_channel_sync_logs_connection USING btree (connection_id, created_at DESC)`
- `INDEX idx_channel_sync_logs_created USING btree (created_at DESC)`

</details>

### channel_unit_mappings

Which unit is which listing/room type/rate plan on a channel.

Primary key: `id` · Unique: `connection_id` + `external_listing_id`; `connection_id` + `unit_id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | uuid | no | gen_random_uuid() | PK |  |
| 2 | `connection_id` | uuid | no |  | FK → `channel_connections.id` (cascade) |  |
| 3 | `unit_id` | uuid | no |  | FK → `units.id` (cascade) |  |
| 4 | `external_listing_id` | text | no |  |  |  |
| 5 | `external_room_type_id` | text | yes |  |  |  |
| 6 | `external_rate_plan_id` | text | yes |  |  |  |
| 7 | `metadata` | jsonb | no | '{}'::jsonb |  |  |
| 8 | `created_at` | timestamptz | no | now() |  |  |
| 9 | `updated_at` | timestamptz | no | now() |  |  |

<details><summary>Indexes (3)</summary>

- `UNIQUE INDEX channel_unit_mappings_connection_id_external_listing_id_key USING btree (connection_id, external_listing_id)`
- `UNIQUE INDEX channel_unit_mappings_connection_id_unit_id_key USING btree (connection_id, unit_id)`
- `INDEX idx_channel_unit_mappings_unit USING btree (unit_id)`

</details>

---

## Website guests and bookings

Guest accounts (profiles), website inquiries and bookings, card checkout, wishlist, reviews, points and guest notifications.

| Table | Purpose |
|---|---|
| [`bookings`](#bookings) | Website bookings (guest-facing): listing, dates, total, status, payment status, assigned sales person, offer and points used. A PMS reservation can point to its booking. |
| [`card_checkout_sessions`](#card_checkout_sessions) | Card payment sessions with the payment gateway (Paymob) for a booking. |
| [`guest_blocklist`](#guest_blocklist) | Blocked guest phone numbers (and why). |
| [`guest_notifications`](#guest_notifications) | Notifications shown to a guest in the app/site. |
| [`guest_push_tokens`](#guest_push_tokens) | Push notification tokens for guest devices. |
| [`inquiries`](#inquiries) | Website booking enquiries (listing, dates, guests, quoted price), possibly turned into a booking. |
| [`job_applications`](#job_applications) | Applications to job openings. |
| [`jobs`](#jobs) | Job openings on the careers page. |
| [`partner_webhook_deliveries`](#partner_webhook_deliveries) | Outgoing webhooks sent to partners (e.g. unit availability), with delivery status. |
| [`profiles`](#profiles) | Website guest accounts (email, name, phone, password hash, Soul points balance). |
| [`reviews`](#reviews) | Guest reviews of a unit. |
| [`site_guest_errors`](#site_guest_errors) | Website errors reported by guest browsers. |
| [`site_guest_events`](#site_guest_events) | Anonymous website analytics events by session. |
| [`soul_points_ledger`](#soul_points_ledger) | Loyalty points earned/spent per guest, per booking or reservation. |
| [`wishlist_items`](#wishlist_items) | Guest wishlist (listing by WordPress id). |

### bookings

Website bookings (guest-facing): listing, dates, total, status, payment status, assigned sales person, offer and points used. A PMS reservation can point to its booking.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | uuid | no | gen_random_uuid() | PK |  |
| 2 | `created_at` | timestamptz | no | now() |  |  |
| 3 | `inquiry_id` | uuid | yes |  | FK → `inquiries.id` (no action) |  |
| 4 | `listing_slug` | text | no |  |  |  |
| 5 | `listing_wp_id` | bigint | no |  | link → `units.wp_post_id` (not enforced) |  |
| 6 | `listing_title` | text | no |  |  |  |
| 7 | `checkin` | date | no |  |  |  |
| 8 | `checkout` | date | no |  |  |  |
| 9 | `guests` | integer | no |  |  |  |
| 10 | `total_egp` | integer | yes |  |  |  |
| 11 | `guest_name` | text | no |  |  |  |
| 12 | `guest_email` | text | yes |  |  |  |
| 13 | `guest_phone` | text | no |  |  |  |
| 14 | `status` | text | no | 'confirmed'::text |  | Allowed: `confirmed`, `cancelled`, `pending`, `held`, `rejected` |
| 15 | `notes` | text | yes |  |  |  |
| 16 | `cancellation_reason` | text | yes |  |  |  |
| 17 | `guest_blocked` | boolean | no | false |  |  |
| 18 | `guest_blocked_reason` | text | yes |  |  |  |
| 19 | `currency` | text | no | 'EGP'::text |  | Allowed: `EGP`, `USD` |
| 20 | `hold_expires_at` | timestamptz | yes |  |  |  |
| 21 | `payment_status` | text | yes | 'pending'::text |  |  |
| 22 | `payment_method` | text | yes |  |  |  |
| 23 | `unit_id` | uuid | yes |  | FK → `units.id` (no action) |  |
| 24 | `assigned_sales_id` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 25 | `commission_snapshot` | jsonb | yes |  |  |  |
| 26 | `id_photo_urls` | text[] | no | '{}'::text[] |  |  |
| 27 | `adults` | integer | yes |  |  |  |
| 28 | `children` | integer | yes |  |  |  |
| 29 | `nanny_count` | integer | yes |  |  |  |
| 30 | `offer_id` | integer | yes |  | FK → `offers.id` (set null) |  |
| 31 | `offer_discount_egp` | numeric | yes |  |  |  |
| 32 | `deleted_at` | timestamptz | yes |  |  |  |
| 33 | `deleted_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 34 | `delete_reason` | text | yes |  |  |  |
| 35 | `assigned_at` | timestamptz | yes |  |  |  |
| 36 | `auto_assigned` | boolean | no | false |  |  |
| 37 | `reminder_count` | integer | no | 0 |  |  |
| 38 | `last_reminder_at` | timestamptz | yes |  |  |  |
| 39 | `escalated_at` | timestamptz | yes |  |  |  |
| 40 | `dates_released_at` | timestamptz | yes |  |  |  |
| 41 | `points_used` | integer | no | 0 |  |  |
| 42 | `points_discount_egp` | numeric(12,2) | no | 0 |  |  |

Other rules (CHECK):
- `CHECK ((guests > 0))`

<details><summary>Indexes (2)</summary>

- `INDEX bookings_open_requests_idx USING btree (status, assigned_sales_id) WHERE (status = ANY (ARRAY['pending'::text, 'held'::text]))`
- `INDEX idx_bookings_dates USING btree (checkin, checkout)`

</details>

### card_checkout_sessions

Card payment sessions with the payment gateway (Paymob) for a booking.

Primary key: `id` · Unique: `merchant_order_id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | uuid | no | gen_random_uuid() | PK |  |
| 2 | `merchant_order_id` | text | no |  | UQ |  |
| 3 | `paymob_order_id` | text | yes |  |  |  |
| 4 | `paymob_payment_key` | text | yes |  |  |  |
| 5 | `status` | text | no | 'pending'::text |  | Allowed: `pending`, `paid`, `failed`, `expired` |
| 6 | `amount_cents` | integer | no |  |  |  |
| 7 | `currency` | text | no | 'EGP'::text |  |  |
| 8 | `payload` | jsonb | no | '{}'::jsonb |  |  |
| 9 | `payment_url` | text | yes |  |  |  |
| 10 | `booking_id` | uuid | yes |  | FK → `bookings.id` (no action) |  |
| 11 | `created_at` | timestamptz | no | now() |  |  |
| 12 | `updated_at` | timestamptz | no | now() |  |  |

<details><summary>Indexes (1)</summary>

- `UNIQUE INDEX card_checkout_sessions_merchant_order_id_key USING btree (merchant_order_id)`

</details>

### guest_blocklist

Blocked guest phone numbers (and why).

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `phone` | text | yes |  |  |  |
| 3 | `inbox_customer_id` | integer | yes |  | link → `inbox_customers.id` (not enforced) |  |
| 4 | `reason` | text | no | ''::text |  |  |
| 5 | `source` | text | no | 'manual'::text |  | Allowed: `manual`, `auto_cancellations` |
| 6 | `active` | boolean | no | true |  |  |
| 7 | `created_by` | integer | yes |  |  |  |
| 8 | `created_at` | timestamptz | no | now() |  |  |
| 9 | `removed_by` | integer | yes |  |  |  |
| 10 | `removed_at` | timestamptz | yes |  |  |  |

<details><summary>Indexes (2)</summary>

- `INDEX guest_blocklist_customer_idx USING btree (inbox_customer_id) WHERE active`
- `INDEX guest_blocklist_phone_idx USING btree (phone) WHERE active`

</details>

### guest_notifications

Notifications shown to a guest in the app/site.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `profile_id` | uuid | no |  | FK → `profiles.id` (cascade) |  |
| 3 | `type` | text | no |  |  |  |
| 4 | `title` | text | no |  |  |  |
| 5 | `body` | text | no |  |  |  |
| 6 | `booking_id` | uuid | yes |  | link → `bookings.id` (not enforced) |  |
| 7 | `dedupe_key` | text | yes |  |  |  |
| 8 | `read_at` | timestamptz | yes |  |  |  |
| 9 | `created_at` | timestamptz | no | now() |  |  |

<details><summary>Indexes (2)</summary>

- `UNIQUE INDEX guest_notifications_dedupe_idx USING btree (profile_id, dedupe_key) WHERE (dedupe_key IS NOT NULL)`
- `INDEX guest_notifications_profile_idx USING btree (profile_id, created_at DESC)`

</details>

### guest_push_tokens

Push notification tokens for guest devices.

Primary key: `id` · Unique: `token`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `profile_id` | uuid | no |  | FK → `profiles.id` (cascade) |  |
| 3 | `token` | text | no |  | UQ |  |
| 4 | `platform` | text | yes |  |  |  |
| 5 | `created_at` | timestamptz | no | now() |  |  |
| 6 | `last_seen_at` | timestamptz | no | now() |  |  |

Other rules (CHECK):
- `CHECK ((token ~ '^(Exponent\|Expo)PushToken\[[A-Za-z0-9_-]+\]$'::text))`

<details><summary>Indexes (2)</summary>

- `INDEX guest_push_tokens_profile_idx USING btree (profile_id)`
- `UNIQUE INDEX guest_push_tokens_token_key USING btree (token)`

</details>

### inquiries

Website booking enquiries (listing, dates, guests, quoted price), possibly turned into a booking.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | uuid | no | gen_random_uuid() | PK |  |
| 2 | `created_at` | timestamptz | no | now() |  |  |
| 3 | `listing_slug` | text | no |  |  |  |
| 4 | `listing_wp_id` | bigint | yes |  | link → `units.wp_post_id` (not enforced) |  |
| 5 | `listing_title` | text | no |  |  |  |
| 6 | `area` | text | yes |  |  |  |
| 7 | `checkin` | date | no |  |  |  |
| 8 | `checkout` | date | no |  |  |  |
| 9 | `nights` | integer | no |  |  |  |
| 10 | `guests` | integer | no |  |  |  |
| 11 | `price_per_night` | integer | yes |  |  |  |
| 12 | `total_egp` | integer | yes |  |  |  |
| 13 | `guest_name` | text | no |  |  |  |
| 14 | `guest_email` | text | yes |  |  |  |
| 15 | `guest_phone` | text | no |  |  |  |
| 16 | `message` | text | yes |  |  |  |
| 17 | `status` | text | no | 'new'::text |  | Allowed: `new`, `confirmed`, `declined`, `expired` |
| 18 | `confirmed_at` | timestamptz | yes |  |  |  |
| 19 | `booking_id` | uuid | yes |  | FK → `bookings.id` (no action) |  |
| 20 | `currency` | text | no | 'EGP'::text |  | Allowed: `EGP`, `USD` |
| 21 | `user_id` | uuid | yes |  | link → `profiles.id` (not enforced) |  |
| 22 | `is_broker_request` | boolean | no | false |  |  |
| 23 | `end_guest_name` | text | yes |  |  |  |
| 24 | `end_guest_phone` | text | yes |  |  |  |
| 25 | `locale` | text | yes |  |  |  |
| 26 | `source` | text | yes | 'soul'::text |  |  |
| 27 | `admin_notes` | text | yes |  |  |  |

Other rules (CHECK):
- `CHECK ((guests > 0))`
- `CHECK ((nights > 0))`

<details><summary>Indexes (1)</summary>

- `INDEX idx_inquiries_status USING btree (status)`

</details>

### job_applications

Applications to job openings.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | uuid | no | gen_random_uuid() | PK |  |
| 2 | `job_id` | uuid | yes |  | FK → `jobs.id` (set null) |  |
| 3 | `full_name` | text | no |  |  |  |
| 4 | `email` | text | yes |  |  |  |
| 5 | `phone` | text | yes |  |  |  |
| 6 | `resume_url` | text | yes |  |  |  |
| 7 | `cover_letter` | text | yes |  |  |  |
| 8 | `status` | text | no | 'Pending'::text |  | Allowed: `Pending`, `Reviewed`, `Shortlisted`, `Rejected`, `new`, `reviewing`, `interview`, `hired`, `rejected` |
| 9 | `created_at` | timestamptz | no | now() |  |  |
| 10 | `current_title` | text | yes |  |  |  |
| 11 | `department` | text | yes |  |  |  |
| 12 | `company` | text | yes |  |  |  |
| 13 | `current_salary` | numeric(12,2) | yes |  |  |  |
| 14 | `expected_salary` | numeric(12,2) | yes |  |  |  |
| 15 | `hr_status` | text | no | 'Pending'::text |  | Allowed: `Pending`, `Accepted`, `Rejected` |
| 16 | `feedback` | text | yes |  |  |  |
| 17 | `sheet_date` | date | yes | CURRENT_DATE |  |  |
| 18 | `source` | text | no | 'website'::text |  | Allowed: `website`, `headhunted` |
| 19 | `created_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 20 | `updated_at` | timestamptz | yes |  |  |  |
| 21 | `hr_name` | text | yes |  |  |  |
| 22 | `source_channel` | text | yes |  |  |  |

<details><summary>Indexes (1)</summary>

- `INDEX job_applications_sheet_date_idx USING btree (sheet_date DESC)`

</details>

### jobs

Job openings on the careers page.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | uuid | no | gen_random_uuid() | PK |  |
| 2 | `title` | text | no |  |  |  |
| 3 | `department` | text | yes |  |  |  |
| 4 | `location` | text | yes |  |  |  |
| 5 | `description` | text | yes |  |  |  |
| 6 | `requirements` | text | yes |  |  |  |
| 7 | `is_open` | boolean | no | true |  |  |
| 8 | `created_at` | timestamptz | no | now() |  |  |

### partner_webhook_deliveries

Outgoing webhooks sent to partners (e.g. unit availability), with delivery status.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | uuid | no |  | PK |  |
| 2 | `event` | text | no |  |  |  |
| 3 | `unit_id` | uuid | yes |  | link → `units.id` (not enforced) |  |
| 4 | `status` | text | no |  |  | Allowed: `success`, `error`, `skipped` |
| 5 | `http_status` | integer | yes |  |  |  |
| 6 | `error` | text | yes |  |  |  |
| 7 | `payload` | jsonb | yes |  |  |  |
| 8 | `created_at` | timestamptz | no | now() |  |  |

<details><summary>Indexes (2)</summary>

- `INDEX idx_partner_webhook_deliveries_created USING btree (created_at DESC)`
- `INDEX idx_partner_webhook_deliveries_unit USING btree (unit_id, created_at DESC)`

</details>

### profiles

Website guest accounts (email, name, phone, password hash, Soul points balance).

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | uuid | no |  | PK |  |
| 2 | `email` | text | no |  |  |  |
| 3 | `full_name` | text | yes |  |  |  |
| 4 | `phone` | text | yes |  |  |  |
| 5 | `default_adults` | integer | yes | 1 |  |  |
| 6 | `default_children` | integer | yes | 0 |  |  |
| 7 | `created_at` | timestamptz | no | now() |  |  |
| 8 | `updated_at` | timestamptz | no | now() |  |  |
| 9 | `password_hash` | text | yes |  |  |  |
| 10 | `password_reset_token_hash` | text | yes |  |  |  |
| 11 | `password_reset_expires_at` | timestamptz | yes |  |  |  |
| 12 | `soul_points` | integer | no | 0 |  |  |
| 13 | `deleted_at` | timestamptz | yes |  |  |  |

Other rules (CHECK):
- `CHECK ((default_adults >= 0))`
- `CHECK ((default_children >= 0))`

<details><summary>Indexes (2)</summary>

- `UNIQUE INDEX profiles_email_uidx USING btree (lower(email)) WHERE ((email IS NOT NULL) AND (email <> ''::text))`
- `INDEX profiles_password_reset_token_hash_idx USING btree (password_reset_token_hash) WHERE (password_reset_token_hash IS NOT NULL)`

</details>

### reviews

Guest reviews of a unit.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | uuid | no | gen_random_uuid() | PK |  |
| 2 | `unit_id` | uuid | yes |  | FK → `units.id` (cascade) |  |
| 3 | `listing_wp_id` | bigint | yes |  | link → `units.wp_post_id` (not enforced) |  |
| 4 | `guest_name` | text | no |  |  |  |
| 5 | `rating` | integer | no |  |  |  |
| 6 | `comment` | text | yes |  |  |  |
| 7 | `published` | boolean | no | false |  |  |
| 8 | `created_at` | timestamptz | no | now() |  |  |
| 9 | `guest_user_id` | uuid | yes |  | FK → `profiles.id` (set null) |  |

Other rules (CHECK):
- `CHECK (((rating >= 1) AND (rating <= 5)))`

<details><summary>Indexes (2)</summary>

- `INDEX idx_reviews_unit_published USING btree (unit_id, created_at DESC) WHERE (published = true)`
- `INDEX idx_reviews_wp_published USING btree (listing_wp_id, created_at DESC) WHERE (published = true)`

</details>

### site_guest_errors

Website errors reported by guest browsers.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | bigint | no | auto-number | PK |  |
| 2 | `fingerprint` | text | no |  |  |  |
| 3 | `error_type` | text | no |  |  |  |
| 4 | `message` | text | no |  |  |  |
| 5 | `path` | text | yes |  |  |  |
| 6 | `status_code` | integer | yes |  |  |  |
| 7 | `session_id` | text | yes |  |  |  |
| 8 | `user_agent` | text | yes |  |  |  |
| 9 | `meta` | jsonb | no | '{}'::jsonb |  |  |
| 10 | `created_at` | timestamptz | no | now() |  |  |

<details><summary>Indexes (3)</summary>

- `INDEX idx_site_guest_errors_created USING btree (created_at DESC)`
- `INDEX idx_site_guest_errors_fp USING btree (fingerprint, created_at DESC)`
- `INDEX idx_site_guest_errors_type USING btree (error_type, created_at DESC)`

</details>

### site_guest_events

Anonymous website analytics events by session.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | bigint | no | auto-number | PK |  |
| 2 | `event` | text | no |  |  |  |
| 3 | `path` | text | yes |  |  |  |
| 4 | `duration_ms` | integer | yes |  |  |  |
| 5 | `session_id` | text | yes |  |  |  |
| 6 | `unit_slug` | text | yes |  |  |  |
| 7 | `meta` | jsonb | no | '{}'::jsonb |  |  |
| 8 | `created_at` | timestamptz | no | now() |  |  |

<details><summary>Indexes (3)</summary>

- `INDEX idx_site_guest_events_created USING btree (created_at DESC)`
- `INDEX idx_site_guest_events_event USING btree (event, created_at DESC)`
- `INDEX idx_site_guest_events_session USING btree (session_id, created_at)`

</details>

### soul_points_ledger

Loyalty points earned/spent per guest, per booking or reservation.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `profile_id` | uuid | no |  | FK → `profiles.id` (cascade) |  |
| 3 | `booking_id` | uuid | yes |  | FK → `bookings.id` (set null) |  |
| 4 | `points` | integer | no |  |  |  |
| 5 | `reason` | text | no |  |  |  |
| 6 | `created_at` | timestamptz | no | now() |  |  |
| 7 | `reservation_id` | integer | yes |  | FK → `reservations.id` (set null) |  |

<details><summary>Indexes (6)</summary>

- `UNIQUE INDEX soul_points_ledger_booking_earn_once USING btree (booking_id) WHERE ((booking_id IS NOT NULL) AND (points > 0) AND (reason <> 'redeem_refund'::text))`
- `UNIQUE INDEX soul_points_ledger_booking_redeem_once USING btree (booking_id) WHERE ((booking_id IS NOT NULL) AND (reason = 'redeem'::text))`
- `UNIQUE INDEX soul_points_ledger_booking_refund_once USING btree (booking_id) WHERE ((booking_id IS NOT NULL) AND (reason = 'redeem_refund'::text))`
- `INDEX soul_points_ledger_profile_idx USING btree (profile_id)`
- `INDEX soul_points_ledger_reason_idx USING btree (reason)`
- `UNIQUE INDEX soul_points_ledger_reservation_earn_once USING btree (reservation_id) WHERE ((reservation_id IS NOT NULL) AND (points > 0))`

</details>

### wishlist_items

Guest wishlist (listing by WordPress id).

Primary key: `user_id` + `listing_wp_id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `user_id` | uuid | no |  | PK<br>link → `profiles.id` (not enforced) |  |
| 2 | `listing_wp_id` | bigint | no |  | PK<br>link → `units.wp_post_id` (not enforced) |  |
| 3 | `listing_slug` | text | yes |  |  |  |
| 4 | `added_at` | timestamptz | no | now() |  |  |

---

## Owners and unit acquisition

Property owners (staff_users with role owner), their units, comment threads, and the pipeline for signing new units.

| Table | Purpose |
|---|---|
| [`acquisition_contracts`](#acquisition_contracts) | Signed management contracts for acquired units. |
| [`acquisition_leads`](#acquisition_leads) | Pipeline of properties the company wants to sign (owner contact, property, expected price, stage). |
| [`acquisition_negotiation_events`](#acquisition_negotiation_events) | Negotiation history for an acquisition lead. |
| [`owner_comment_messages`](#owner_comment_messages) | Messages in an owner comment thread. |
| [`owner_comment_threads`](#owner_comment_threads) | Comment threads between owners and the company, optionally about a unit. |
| [`owner_units`](#owner_units) | Which owner (staff_users, role owner) owns which unit. |

### acquisition_contracts

Signed management contracts for acquired units.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `lead_id` | integer | no |  | FK → `acquisition_leads.id` (cascade) |  |
| 3 | `unit_id` | uuid | yes |  | FK → `units.id` (set null) |  |
| 4 | `title` | text | no | 'Management agreement'::text |  |  |
| 5 | `file_url` | text | yes |  |  |  |
| 6 | `storage_ref` | text | yes |  |  |  |
| 7 | `terms` | jsonb | no | '{}'::jsonb |  |  |
| 8 | `signed_at` | timestamptz | yes |  |  |  |
| 9 | `status` | varchar(20) | no | 'draft'::character varying |  | Allowed: `draft`, `sent`, `signed`, `void` |
| 10 | `created_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 11 | `created_at` | timestamptz | no | now() |  |  |
| 12 | `updated_at` | timestamptz | no | now() |  |  |

<details><summary>Indexes (1)</summary>

- `INDEX acquisition_contracts_lead_idx USING btree (lead_id)`

</details>

### acquisition_leads

Pipeline of properties the company wants to sign (owner contact, property, expected price, stage).

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `title` | text | no |  |  |  |
| 3 | `owner_name` | text | yes |  |  |  |
| 4 | `owner_phone` | text | yes |  |  |  |
| 5 | `owner_email` | text | yes |  |  |  |
| 6 | `destination` | text | yes |  |  |  |
| 7 | `project` | text | yes |  |  |  |
| 8 | `property_type` | text | yes |  |  |  |
| 9 | `beds` | integer | yes |  |  |  |
| 10 | `baths` | integer | yes |  |  |  |
| 11 | `expected_price` | numeric(14,2) | yes |  |  |  |
| 12 | `stage` | varchar(40) | no | 'pending'::character varying |  | Allowed: `pending`, `signed`, `rejected` |
| 13 | `unit_id` | uuid | yes |  | FK → `units.id` (set null) |  |
| 14 | `notes` | text | yes |  |  |  |
| 15 | `sla_due_at` | timestamptz | yes |  |  |  |
| 16 | `created_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 17 | `created_at` | timestamptz | no | now() |  |  |
| 18 | `updated_at` | timestamptz | no | now() |  |  |
| 19 | `furnishing_status` | text | yes |  |  |  |
| 20 | `preferred_contact_time` | text | yes |  |  |  |
| 21 | `source` | text | no | 'manual'::text |  |  |

<details><summary>Indexes (2)</summary>

- `INDEX acquisition_leads_source_idx USING btree (source)`
- `INDEX acquisition_leads_stage_idx USING btree (stage)`

</details>

### acquisition_negotiation_events

Negotiation history for an acquisition lead.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `lead_id` | integer | no |  | FK → `acquisition_leads.id` (cascade) |  |
| 3 | `note` | text | no |  |  |  |
| 4 | `proposed_price` | numeric(14,2) | yes |  |  |  |
| 5 | `counter_price` | real | yes |  |  |  |
| 6 | `outcome` | varchar(40) | yes |  |  | Allowed: `pending`, `accepted`, `rejected`, `countered`, `deferred` |
| 7 | `created_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 8 | `created_at` | timestamptz | no | now() |  |  |

<details><summary>Indexes (1)</summary>

- `INDEX acquisition_negotiation_events_lead_idx USING btree (lead_id, created_at DESC)`

</details>

### owner_comment_messages

Messages in an owner comment thread.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `thread_id` | integer | no |  | FK → `owner_comment_threads.id` (cascade) |  |
| 3 | `author_id` | integer | no |  | FK → `staff_users.id` (no action) |  |
| 4 | `from_owner` | boolean | no |  |  |  |
| 5 | `body` | text | no |  |  |  |
| 6 | `created_at` | timestamptz | no | now() |  |  |

<details><summary>Indexes (1)</summary>

- `INDEX owner_comment_messages_thread_idx USING btree (thread_id, created_at)`

</details>

### owner_comment_threads

Comment threads between owners and the company, optionally about a unit.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `owner_id` | integer | no |  | FK → `staff_users.id` (cascade) |  |
| 3 | `unit_id` | uuid | yes |  | FK → `units.id` (set null) |  |
| 4 | `subject` | varchar(200) | no |  |  |  |
| 5 | `status` | varchar(16) | no | 'open'::character varying |  | Allowed: `open`, `resolved` |
| 6 | `last_message_at` | timestamptz | no | now() |  |  |
| 7 | `last_message_from` | varchar(16) | no | 'owner'::character varying |  | Allowed: `owner`, `staff` |
| 8 | `owner_last_read_at` | timestamptz | yes |  |  |  |
| 9 | `staff_last_read_at` | timestamptz | yes |  |  |  |
| 10 | `resolved_by` | integer | yes |  | FK → `staff_users.id` (no action) |  |
| 11 | `resolved_at` | timestamptz | yes |  |  |  |
| 12 | `created_at` | timestamptz | no | now() |  |  |

<details><summary>Indexes (2)</summary>

- `INDEX owner_comment_threads_owner_idx USING btree (owner_id, last_message_at DESC)`
- `INDEX owner_comment_threads_status_idx USING btree (status, last_message_at DESC)`

</details>

### owner_units

Which owner (staff_users, role owner) owns which unit.

Primary key: `id` · Unique: `owner_id` + `unit_id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `owner_id` | integer | no |  | FK → `staff_users.id` (no action) |  |
| 3 | `unit_id` | uuid | no |  | FK → `units.id` (no action) |  |
| 4 | `created_at` | timestamptz | yes | now() |  |  |

<details><summary>Indexes (1)</summary>

- `UNIQUE INDEX owner_units_owner_id_unit_id_key USING btree (owner_id, unit_id)`

</details>

---

## Inbox, leads and chatbot (CRM)

The unified inbox (WhatsApp, Instagram, Facebook, website chat), customers, conversations, leads and their stages, SLA tracking and the chatbot.

| Table | Purpose |
|---|---|
| [`chatbot_messages`](#chatbot_messages) | Messages in a chatbot session. |
| [`chatbot_sessions`](#chatbot_sessions) | Website/WhatsApp chatbot sessions and what was collected. |
| [`inbox_agents`](#inbox_agents) | Inbox settings per staff member (availability, capacity). |
| [`inbox_assignments`](#inbox_assignments) | History of conversation assignment changes. |
| [`inbox_channels`](#inbox_channels) | Connected messaging channels (WhatsApp number, Instagram/Facebook page, website chat). |
| [`inbox_comments`](#inbox_comments) | Public social media comments (posts/ads) captured into the inbox. |
| [`inbox_conversation_assignees`](#inbox_conversation_assignees) | Staff members assigned to a conversation. |
| [`inbox_conversations`](#inbox_conversations) | A chat thread with a customer on a channel: status, assignment, classification (type), lead link, SLA timers. |
| [`inbox_customer_identities`](#inbox_customer_identities) | A customer's identity on one channel (phone, IG id, …). |
| [`inbox_customers`](#inbox_customers) | A person talking to the company (merged across channels). |
| [`inbox_events`](#inbox_events) | Append-only event log of inbox activity. |
| [`inbox_follow_ups`](#inbox_follow_ups) | Scheduled follow-ups on a conversation/lead. |
| [`inbox_lead_stage_history`](#inbox_lead_stage_history) | History of a lead's stage changes. |
| [`inbox_lead_stages`](#inbox_lead_stages) | Lookup of lead stages (key, label, order). |
| [`inbox_leads`](#inbox_leads) | Sales leads from conversations: stage, unit, dates, value, outcome, and the reservation they became. |
| [`inbox_lost_reasons`](#inbox_lost_reasons) | Lookup of reasons a lead was lost. |
| [`inbox_messages`](#inbox_messages) | Messages in a conversation. |
| [`inbox_notes`](#inbox_notes) | Internal staff notes on a conversation. |
| [`inbox_responses`](#inbox_responses) | Response-time measurements per reply (raw and SLA seconds). |
| [`inbox_settings`](#inbox_settings) | Inbox key/value settings. |
| [`inbox_sla_events`](#inbox_sla_events) | SLA breaches/events on a conversation. |
| [`inbox_templates`](#inbox_templates) | Saved reply templates. |
| [`inbox_users`](#inbox_users) | View: staff users as the inbox sees them. |
| [`inbox_webhook_log`](#inbox_webhook_log) | Raw log of incoming channel webhooks. |
| [`sales_notifications`](#sales_notifications) | Notifications to sales staff. |
| [`whatsapp_outbound_log`](#whatsapp_outbound_log) | Log of outgoing WhatsApp messages. |

### chatbot_messages

Messages in a chatbot session.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `session_id` | integer | no |  | FK → `chatbot_sessions.id` (cascade) |  |
| 3 | `role` | text | no |  |  | Allowed: `customer`, `bot`, `agent`, `system` |
| 4 | `body` | text | no | ''::text |  |  |
| 5 | `units` | jsonb | yes |  |  |  |
| 6 | `inbox_message_id` | integer | yes |  |  |  |
| 7 | `created_at` | timestamptz | no | now() |  |  |
| 8 | `attachments` | jsonb | yes |  |  |  |

<details><summary>Indexes (2)</summary>

- `UNIQUE INDEX chatbot_messages_inbox_uq USING btree (inbox_message_id) WHERE (inbox_message_id IS NOT NULL)`
- `INDEX chatbot_messages_session_idx USING btree (session_id, id)`

</details>

### chatbot_sessions

Website/WhatsApp chatbot sessions and what was collected.

Primary key: `id` · Unique: `token`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `token` | text | no |  | UQ |  |
| 3 | `channel_kind` | text | no | 'instagram'::text |  | Allowed: `instagram`, `messenger`, `website` |
| 4 | `customer_name` | text | no |  |  |  |
| 5 | `status` | text | no | 'bot'::text |  | Allowed: `bot`, `handed_off` |
| 6 | `handoff_reason` | text | yes |  |  |  |
| 7 | `inbox_conversation_id` | integer | yes |  | link → `inbox_conversations.id` (not enforced) |  |
| 8 | `shown_unit_ids` | text[] | no | '{}'::text[] |  |  |
| 9 | `ai_provider` | text | yes |  |  |  |
| 10 | `history` | jsonb | no | '[]'::jsonb |  |  |
| 11 | `input_tokens` | integer | no | 0 |  |  |
| 12 | `output_tokens` | integer | no | 0 |  |  |
| 13 | `created_by` | integer | yes |  | FK → `staff_users.id` (no action) |  |
| 14 | `created_at` | timestamptz | no | now() |  |  |
| 15 | `updated_at` | timestamptz | no | now() |  |  |
| 16 | `lead_id` | integer | yes |  | link → `inbox_leads.id` (not enforced) |  |
| 17 | `mode` | text | no | 'test'::text |  | Allowed: `test`, `live`, `website` |
| 18 | `live_conversation_id` | integer | yes |  |  |  |
| 19 | `paused_until` | timestamptz | yes |  |  |  |
| 20 | `last_seen_message_id` | integer | no | 0 |  |  |
| 21 | `handed_off_at` | timestamptz | yes |  |  |  |
| 22 | `phone` | text | yes |  |  |  |
| 23 | `profile_id` | uuid | yes |  | link → `profiles.id` (not enforced) |  |

<details><summary>Indexes (2)</summary>

- `UNIQUE INDEX chatbot_sessions_live_conv_uq USING btree (live_conversation_id) WHERE (live_conversation_id IS NOT NULL)`
- `UNIQUE INDEX chatbot_sessions_token_key USING btree (token)`

</details>

### inbox_agents

Inbox settings per staff member (availability, capacity).

Primary key: `staff_user_id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `staff_user_id` | integer | no |  | PK<br>FK → `staff_users.id` (cascade) |  |
| 2 | `inbox_role` | text | yes |  |  | Allowed: `none`, `agent`, `supervisor`, `manager` |
| 3 | `in_rotation` | smallint | yes |  |  |  |
| 4 | `max_open` | integer | no | 30 |  |  |
| 5 | `presence` | text | no | 'offline'::text |  | Allowed: `online`, `away`, `offline` |
| 6 | `last_seen_at` | bigint | yes |  |  |  |
| 7 | `last_assigned_at` | bigint | yes |  |  |  |

### inbox_assignments

History of conversation assignment changes.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `conversation_id` | integer | no |  | FK → `inbox_conversations.id` (no action) |  |
| 3 | `from_user_id` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 4 | `to_user_id` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 5 | `by_user_id` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 6 | `reason` | text | no |  |  |  |
| 7 | `at` | bigint | no |  |  |  |

<details><summary>Indexes (3)</summary>

- `INDEX idx_inbox_assignments_at USING btree (at)`
- `INDEX idx_inbox_assignments_conv USING btree (conversation_id, at)`
- `INDEX inbox_assignments_reason_at_idx USING btree (reason, at)`

</details>

### inbox_channels

Connected messaging channels (WhatsApp number, Instagram/Facebook page, website chat).

Primary key: `id` · Unique: `kind` + `external_id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `kind` | text | no |  |  | Allowed: `messenger`, `instagram`, `whatsapp`, `website` |
| 3 | `name` | text | no |  |  |  |
| 4 | `external_id` | text | no |  |  |  |
| 5 | `page_id` | text | yes |  |  |  |
| 6 | `waba_id` | text | yes |  |  |  |
| 7 | `access_token_enc` | text | yes |  |  |  |
| 8 | `active` | smallint | no | 1 |  |  |
| 9 | `created_at` | bigint | no |  |  |  |

<details><summary>Indexes (1)</summary>

- `UNIQUE INDEX inbox_channels_kind_external_id_key USING btree (kind, external_id)`

</details>

### inbox_comments

Public social media comments (posts/ads) captured into the inbox.

Primary key: `id` · Unique: `platform` + `external_id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `channel_id` | integer | no |  | FK → `inbox_channels.id` (no action) |  |
| 3 | `platform` | text | no |  |  | Allowed: `facebook`, `instagram` |
| 4 | `external_id` | text | no |  |  |  |
| 5 | `post_id` | text | yes |  |  |  |
| 6 | `post_link` | text | yes |  |  |  |
| 7 | `parent_external_id` | text | yes |  |  |  |
| 8 | `author_external_id` | text | yes |  |  |  |
| 9 | `author_name` | text | yes |  |  |  |
| 10 | `body` | text | yes |  |  |  |
| 11 | `created_at` | bigint | no |  |  |  |
| 12 | `status` | text | no | 'new'::text |  | Allowed: `new`, `replied`, `handled` |
| 13 | `assigned_user_id` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 14 | `public_reply` | text | yes |  |  |  |
| 15 | `public_reply_at` | bigint | yes |  |  |  |
| 16 | `public_reply_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 17 | `private_reply_at` | bigint | yes |  |  |  |
| 18 | `private_reply_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 19 | `customer_id` | integer | yes |  | FK → `inbox_customers.id` (no action) |  |
| 20 | `lead_id` | integer | yes |  | FK → `inbox_leads.id` (no action) |  |
| 21 | `handled_at` | bigint | yes |  |  |  |
| 22 | `handled_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |

<details><summary>Indexes (2)</summary>

- `INDEX idx_inbox_comments_status USING btree (status, created_at)`
- `UNIQUE INDEX inbox_comments_platform_external_id_key USING btree (platform, external_id)`

</details>

### inbox_conversation_assignees

Staff members assigned to a conversation.

Primary key: `conversation_id` + `user_id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `conversation_id` | integer | no |  | PK<br>FK → `inbox_conversations.id` (cascade) |  |
| 2 | `user_id` | integer | no |  | PK<br>FK → `staff_users.id` (cascade) |  |
| 3 | `assigned_at` | bigint | no |  |  |  |

<details><summary>Indexes (1)</summary>

- `INDEX idx_inbox_assignees_user USING btree (user_id)`

</details>

### inbox_conversations

A chat thread with a customer on a channel: status, assignment, classification (type), lead link, SLA timers.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `customer_id` | integer | no |  | FK → `inbox_customers.id` (no action) |  |
| 3 | `identity_id` | integer | no |  | FK → `inbox_customer_identities.id` (no action) |  |
| 4 | `channel_id` | integer | no |  | FK → `inbox_channels.id` (no action) |  |
| 5 | `channel_kind` | text | no |  |  |  |
| 6 | `status` | text | no | 'needs_reply'::text |  | Allowed: `needs_reply`, `waiting_customer`, `snoozed`, `closed` |
| 7 | `type` | text | no | 'unknown'::text |  | Allowed: `unknown`, `sales_lead`, `existing_guest`, `owner`, `broker`, `complaint`, `supplier`, `spam`, `other` |
| 8 | `priority` | text | no | 'normal'::text |  | Allowed: `normal`, `high`, `urgent` |
| 9 | `assigned_user_id` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 10 | `assigned_at` | bigint | yes |  |  |  |
| 11 | `awaiting_since` | bigint | yes |  |  |  |
| 12 | `sla_start_at` | bigint | yes |  |  |  |
| 13 | `sla_due_at` | bigint | yes |  |  |  |
| 14 | `sla_warned` | smallint | no | 0 |  |  |
| 15 | `sla_breached` | smallint | no | 0 |  |  |
| 16 | `escalation_level` | smallint | no | 0 |  |  |
| 17 | `reassign_count` | smallint | no | 0 |  |  |
| 18 | `last_message_at` | bigint | yes |  |  |  |
| 19 | `last_inbound_at` | bigint | yes |  |  |  |
| 20 | `last_message_preview` | text | yes |  |  |  |
| 21 | `unread_count` | integer | no | 0 |  |  |
| 22 | `snooze_until` | bigint | yes |  |  |  |
| 23 | `current_lead_id` | integer | yes |  | link → `inbox_leads.id` (not enforced) |  |
| 24 | `source` | text | yes |  |  |  |
| 25 | `ad_id` | text | yes |  |  |  |
| 26 | `ad_ref_json` | text | yes |  |  |  |
| 27 | `ai_json` | text | yes |  |  |  |
| 28 | `ai_summary` | text | yes |  |  |  |
| 29 | `night_ai_replies` | integer | no | 0 |  |  |
| 30 | `created_at` | bigint | no |  |  |  |
| 31 | `closed_at` | bigint | yes |  |  |  |
| 32 | `snooze_alarm_at` | bigint | yes |  |  |  |
| 33 | `snooze_alarm_by` | integer | yes |  |  |  |
| 34 | `snooze_alarm_seen` | smallint | no | 0 |  |  |
| 35 | `rotate_pending` | smallint | no | 0 |  |  |

<details><summary>Indexes (4)</summary>

- `INDEX idx_inbox_conv_assigned USING btree (assigned_user_id, status)`
- `INDEX idx_inbox_conv_customer USING btree (customer_id)`
- `INDEX idx_inbox_conv_identity USING btree (identity_id)`
- `INDEX idx_inbox_conv_status USING btree (status, last_message_at)`

</details>

### inbox_customer_identities

A customer's identity on one channel (phone, IG id, …).

Primary key: `id` · Unique: `channel_id` + `external_id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `customer_id` | integer | no |  | FK → `inbox_customers.id` (no action) |  |
| 3 | `channel_id` | integer | no |  | FK → `inbox_channels.id` (no action) |  |
| 4 | `channel_kind` | text | no |  |  |  |
| 5 | `external_id` | text | no |  |  |  |
| 6 | `display_name` | text | yes |  |  |  |
| 7 | `username` | text | yes |  |  |  |
| 8 | `created_at` | bigint | no |  |  |  |

<details><summary>Indexes (2)</summary>

- `INDEX idx_inbox_identities_customer USING btree (customer_id)`
- `UNIQUE INDEX inbox_customer_identities_channel_id_external_id_key USING btree (channel_id, external_id)`

</details>

### inbox_customers

A person talking to the company (merged across channels).

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `name` | text | yes |  |  |  |
| 3 | `phone` | text | yes |  |  |  |
| 4 | `email` | text | yes |  |  |  |
| 5 | `avatar_url` | text | yes |  |  |  |
| 6 | `notes` | text | yes |  |  |  |
| 7 | `is_simulated` | smallint | no | 0 |  |  |
| 8 | `created_at` | bigint | no |  |  |  |
| 9 | `updated_at` | bigint | no |  |  |  |

<details><summary>Indexes (1)</summary>

- `INDEX idx_inbox_customers_phone USING btree (phone)`

</details>

### inbox_events

Append-only event log of inbox activity.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | bigint | no | auto-number | PK |  |
| 2 | `conversation_id` | integer | yes |  |  |  |
| 3 | `lead_id` | integer | yes |  |  |  |
| 4 | `user_id` | integer | yes |  |  |  |
| 5 | `type` | text | no |  |  |  |
| 6 | `data_json` | text | yes |  |  |  |
| 7 | `at` | bigint | no |  |  |  |

<details><summary>Indexes (3)</summary>

- `INDEX idx_inbox_events_at USING btree (at)`
- `INDEX idx_inbox_events_conv USING btree (conversation_id, at)`
- `INDEX idx_inbox_events_lead USING btree (lead_id)`

</details>

Triggers: `inbox_events_no_change` (BEFORE DELETE,UPDATE)

### inbox_follow_ups

Scheduled follow-ups on a conversation/lead.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `lead_id` | integer | yes |  | FK → `inbox_leads.id` (no action) |  |
| 3 | `conversation_id` | integer | yes |  | FK → `inbox_conversations.id` (no action) |  |
| 4 | `assigned_user_id` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 5 | `due_at` | bigint | no |  |  |  |
| 6 | `note` | text | yes |  |  |  |
| 7 | `status` | text | no | 'open'::text |  | Allowed: `open`, `done`, `cancelled` |
| 8 | `notified` | smallint | no | 0 |  |  |
| 9 | `escalated` | smallint | no | 0 |  |  |
| 10 | `created_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 11 | `created_at` | bigint | no |  |  |  |
| 12 | `done_at` | bigint | yes |  |  |  |
| 13 | `done_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |

<details><summary>Indexes (1)</summary>

- `INDEX idx_inbox_followups_due USING btree (status, due_at)`

</details>

### inbox_lead_stage_history

History of a lead's stage changes.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `lead_id` | integer | no |  | FK → `inbox_leads.id` (no action) |  |
| 3 | `from_stage` | text | yes |  |  |  |
| 4 | `to_stage` | text | no |  |  |  |
| 5 | `user_id` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 6 | `at` | bigint | no |  |  |  |

<details><summary>Indexes (1)</summary>

- `INDEX idx_inbox_lsh_lead USING btree (lead_id, at)`

</details>

### inbox_lead_stages

Lookup of lead stages (key, label, order).

Primary key: `key`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `key` | text | no |  | PK |  |
| 2 | `name_en` | text | no |  |  |  |
| 3 | `name_ar` | text | no |  |  |  |
| 4 | `position` | integer | no |  |  |  |
| 5 | `kind` | text | no |  |  | Allowed: `open`, `won`, `lost`, `invalid` |
| 6 | `requires_phone` | smallint | no | 0 |  |  |
| 7 | `requires_follow_up` | smallint | no | 0 |  |  |
| 8 | `is_qualified` | smallint | no | 0 |  |  |
| 9 | `active` | smallint | no | 1 |  |  |

### inbox_leads

Sales leads from conversations: stage, unit, dates, value, outcome, and the reservation they became.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `customer_id` | integer | no |  | FK → `inbox_customers.id` (no action) |  |
| 3 | `conversation_id` | integer | yes |  | FK → `inbox_conversations.id` (no action) |  |
| 4 | `stage_key` | text | no |  | FK → `inbox_lead_stages.key` (no action) |  |
| 5 | `owner_user_id` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 6 | `source` | text | yes |  |  |  |
| 7 | `campaign` | text | yes |  |  |  |
| 8 | `project` | text | yes |  |  |  |
| 9 | `unit_type` | text | yes |  |  |  |
| 10 | `unit_id` | uuid | yes |  | FK → `units.id` (set null) |  |
| 11 | `check_in` | text | yes |  |  |  |
| 12 | `check_out` | text | yes |  |  |  |
| 13 | `guests` | integer | yes |  |  |  |
| 14 | `budget` | text | yes |  |  |  |
| 15 | `temperature` | text | yes |  |  | Allowed: `hot`, `warm`, `cold` |
| 16 | `lost_reason_key` | text | yes |  | FK → `inbox_lost_reasons.key` (no action) |  |
| 17 | `lost_note` | text | yes |  |  |  |
| 18 | `booking_ref` | text | yes |  |  |  |
| 19 | `booking_value` | numeric(14,2) | yes |  |  |  |
| 20 | `reservation_id` | integer | yes |  | FK → `reservations.id` (set null) |  |
| 21 | `created_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 22 | `created_at` | bigint | no |  |  |  |
| 23 | `updated_at` | bigint | no |  |  |  |
| 24 | `qualified_at` | bigint | yes |  |  |  |
| 25 | `won_at` | bigint | yes |  |  |  |
| 26 | `closed_at` | bigint | yes |  |  |  |

<details><summary>Indexes (5)</summary>

- `INDEX idx_inbox_leads_conv USING btree (conversation_id)`
- `INDEX idx_inbox_leads_created USING btree (created_at)`
- `INDEX idx_inbox_leads_customer USING btree (customer_id)`
- `INDEX idx_inbox_leads_reservation USING btree (reservation_id)`
- `INDEX idx_inbox_leads_stage USING btree (stage_key, owner_user_id)`

</details>

### inbox_lost_reasons

Lookup of reasons a lead was lost.

Primary key: `key`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `key` | text | no |  | PK |  |
| 2 | `name_en` | text | no |  |  |  |
| 3 | `name_ar` | text | no |  |  |  |
| 4 | `position` | integer | no |  |  |  |
| 5 | `active` | smallint | no | 1 |  |  |

### inbox_messages

Messages in a conversation.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `conversation_id` | integer | no |  | FK → `inbox_conversations.id` (no action) |  |
| 3 | `direction` | text | no |  |  | Allowed: `in`, `out` |
| 4 | `sender_type` | text | no |  |  | Allowed: `customer`, `agent`, `ai`, `auto`, `external` |
| 5 | `user_id` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 6 | `channel_kind` | text | no |  |  |  |
| 7 | `external_id` | text | yes |  |  |  |
| 8 | `body` | text | yes |  |  |  |
| 9 | `attachments_json` | text | yes |  |  |  |
| 10 | `delivery_status` | text | no | 'received'::text |  | Allowed: `received`, `pending`, `sent`, `delivered`, `read`, `failed` |
| 11 | `error` | text | yes |  |  |  |
| 12 | `created_at` | bigint | no |  |  |  |

<details><summary>Indexes (3)</summary>

- `INDEX idx_inbox_messages_conv USING btree (conversation_id, created_at)`
- `INDEX idx_inbox_messages_created USING btree (created_at)`
- `UNIQUE INDEX uq_inbox_messages_external USING btree (channel_kind, external_id) WHERE (external_id IS NOT NULL)`

</details>

### inbox_notes

Internal staff notes on a conversation.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `conversation_id` | integer | no |  | FK → `inbox_conversations.id` (no action) |  |
| 3 | `user_id` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 4 | `body` | text | no |  |  |  |
| 5 | `created_at` | bigint | no |  |  |  |

<details><summary>Indexes (1)</summary>

- `INDEX idx_inbox_notes_conv USING btree (conversation_id)`

</details>

### inbox_responses

Response-time measurements per reply (raw and SLA seconds).

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `conversation_id` | integer | no |  | FK → `inbox_conversations.id` (no action) |  |
| 3 | `user_id` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 4 | `assigned_user_id` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 5 | `channel_kind` | text | no |  |  |  |
| 6 | `awaiting_since` | bigint | no |  |  |  |
| 7 | `sla_start_at` | bigint | no |  |  |  |
| 8 | `responded_at` | bigint | no |  |  |  |
| 9 | `seconds_raw` | integer | no |  |  |  |
| 10 | `seconds_sla` | integer | no |  |  |  |
| 11 | `within_sla` | smallint | no |  |  |  |
| 12 | `is_first` | smallint | no |  |  |  |

<details><summary>Indexes (1)</summary>

- `INDEX idx_inbox_responses_at USING btree (responded_at)`

</details>

### inbox_settings

Inbox key/value settings.

Primary key: `key`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `key` | text | no |  | PK |  |
| 2 | `value` | jsonb | no |  |  |  |

### inbox_sla_events

SLA breaches/events on a conversation.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `conversation_id` | integer | no |  | FK → `inbox_conversations.id` (no action) |  |
| 3 | `user_id` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 4 | `kind` | text | no |  |  | Allowed: `warning`, `breach`, `escalation_supervisor`, `escalation_manager` |
| 5 | `at` | bigint | no |  |  |  |

<details><summary>Indexes (1)</summary>

- `INDEX idx_inbox_sla_events_at USING btree (at)`

</details>

### inbox_templates

Saved reply templates.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `title` | text | no |  |  |  |
| 3 | `body` | text | no |  |  |  |
| 4 | `shortcut` | text | yes |  |  |  |
| 5 | `active` | smallint | no | 1 |  |  |
| 6 | `created_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 7 | `created_at` | bigint | no |  |  |  |
| 8 | `updated_at` | bigint | yes |  |  |  |

### inbox_users

_View._ View: staff users as the inbox sees them.

Primary key: —

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | yes |  |  |  |
| 2 | `name` | text | yes |  |  |  |
| 3 | `pms_role` | varchar(50) | yes |  |  |  |
| 4 | `role` | text | yes |  |  |  |
| 5 | `active` | integer | yes |  |  |  |
| 6 | `in_rotation` | integer | yes |  |  |  |
| 7 | `max_open` | integer | yes |  |  |  |
| 8 | `presence` | text | yes |  |  |  |
| 9 | `last_seen_at` | bigint | yes |  |  |  |
| 10 | `last_assigned_at` | bigint | yes |  |  |  |
| 11 | `role_override` | text | yes |  |  |  |

### inbox_webhook_log

Raw log of incoming channel webhooks.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | bigint | no | auto-number | PK |  |
| 2 | `object` | text | yes |  |  |  |
| 3 | `received_at` | bigint | no |  |  |  |
| 4 | `payload` | text | yes |  |  |  |
| 5 | `error` | text | yes |  |  |  |

<details><summary>Indexes (1)</summary>

- `INDEX idx_inbox_webhook_log_at USING btree (received_at)`

</details>

### sales_notifications

Notifications to sales staff.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `user_id` | integer | no |  | FK → `staff_users.id` (no action) |  |
| 3 | `title` | varchar(255) | no |  |  |  |
| 4 | `message` | text | no |  |  |  |
| 5 | `is_read` | integer | yes | 0 |  |  |
| 6 | `meta` | jsonb | yes | '{}'::jsonb |  |  |
| 7 | `created_at` | timestamptz | yes | now() |  |  |

### whatsapp_outbound_log

Log of outgoing WhatsApp messages.

Primary key: `id` · Unique: `kind` + `entity_type` + `entity_id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `kind` | varchar(40) | no |  |  |  |
| 3 | `entity_type` | varchar(40) | no |  |  |  |
| 4 | `entity_id` | text | no |  |  |  |
| 5 | `phone` | text | yes |  |  |  |
| 6 | `status` | varchar(20) | no | 'sent'::character varying |  |  |
| 7 | `error_message` | text | yes |  |  |  |
| 8 | `provider_message_id` | text | yes |  |  |  |
| 9 | `created_at` | timestamptz | no | now() |  |  |

<details><summary>Indexes (2)</summary>

- `INDEX whatsapp_outbound_log_created_idx USING btree (created_at DESC)`
- `UNIQUE INDEX whatsapp_outbound_log_kind_entity_uidx USING btree (kind, entity_type, entity_id)`

</details>

---

## Staff, HR and payroll

Staff accounts, attendance, leave/WFH/loan requests, salary deductions and bonuses, payroll, hiring and tasks.

| Table | Purpose |
|---|---|
| [`attendance_sites`](#attendance_sites) | Places staff may clock in from (location and radius). |
| [`employees`](#employees) | Separate employee list with salary system (HR employees endpoint), from before staff_users carried salaries. Still editable. |
| [`hiring_schedule`](#hiring_schedule) | Interview schedule and hiring feedback. |
| [`hr_deduction_rules`](#hr_deduction_rules) | Lateness/absence deduction rules (time windows and factors). |
| [`hr_payroll_rules`](#hr_payroll_rules) | Payroll rules that generate deductions/bonuses. |
| [`ops_attendance`](#ops_attendance) | Operations staff attendance photos with location. |
| [`salary_deductions`](#salary_deductions) | Salary deductions for the employees table. |
| [`staff_attendance`](#staff_attendance) | Daily attendance per staff member (status, check-in/out, deduction). |
| [`staff_clock_events`](#staff_clock_events) | Individual clock-in/out events with site and passkey. |
| [`staff_emergency_holidays`](#staff_emergency_holidays) | Company-wide emergency holidays. |
| [`staff_excuse_grants`](#staff_excuse_grants) | Extra excuses granted to a staff member for a pay cycle. |
| [`staff_leave_requests`](#staff_leave_requests) | Holiday, excuse and mission requests with their approval steps. |
| [`staff_loan_requests`](#staff_loan_requests) | Salary loan requests with approval steps; the approved loan becomes a salary deduction. |
| [`staff_payroll_entries`](#staff_payroll_entries) | Monthly payroll per staff member: base, deductions, bonuses, net, paid. |
| [`staff_push_tokens`](#staff_push_tokens) | Push notification tokens for staff devices. |
| [`staff_salary_bonuses`](#staff_salary_bonuses) | Salary bonuses (including from KPI targets). |
| [`staff_salary_deductions`](#staff_salary_deductions) | Salary deductions and penalties (lateness, absence, loans, …). |
| [`staff_task_comments`](#staff_task_comments) | Comments on staff tasks. |
| [`staff_tasks`](#staff_tasks) | Tasks assigned to staff members, with completion proof. |
| [`staff_user_managers`](#staff_user_managers) | Extra managers for staff with more than one manager. |
| [`staff_users`](#staff_users) | Every staff login (and owners, role owner): role, department, manager, salary, leave balances, commission %. Referenced by most tables (who created, approved or owns what). |
| [`staff_webauthn_credentials`](#staff_webauthn_credentials) | Passkeys for staff sign-in / clock-in. |
| [`staff_wfh_requests`](#staff_wfh_requests) | Work-from-home requests with approval steps. |
| [`tasks`](#tasks) | General task list. |

### attendance_sites

Places staff may clock in from (location and radius).

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `name` | text | no |  |  |  |
| 3 | `lat` | float8 | no |  |  |  |
| 4 | `lng` | float8 | no |  |  |  |
| 5 | `radius_m` | integer | no | 300 |  |  |
| 6 | `active` | boolean | no | true |  |  |
| 7 | `created_at` | timestamptz | no | now() |  |  |

Other rules (CHECK):
- `CHECK (((radius_m >= 50) AND (radius_m <= 5000)))`

### employees

Separate employee list with salary system (HR employees endpoint), from before staff_users carried salaries. Still editable.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `name` | varchar(255) | no |  |  |  |
| 3 | `phone` | varchar(100) | yes |  |  |  |
| 4 | `salary_system` | varchar(50) | no |  |  | Allowed: `full`, `split` |
| 5 | `base_salary` | numeric(14,2) | no |  |  |  |
| 6 | `performance_pct` | real | yes | 40 |  |  |
| 7 | `is_active` | integer | yes | 1 |  |  |
| 8 | `created_at` | timestamptz | yes | now() |  |  |

### hiring_schedule

Interview schedule and hiring feedback.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `calling_date` | date | yes |  |  |  |
| 3 | `interview_date` | date | yes |  |  |  |
| 4 | `interview_time` | time without time zone | yes |  |  |  |
| 5 | `second_interview` | text | yes |  |  |  |
| 6 | `hr_name` | text | yes |  |  |  |
| 7 | `full_name` | text | no |  |  |  |
| 8 | `title` | text | yes |  |  |  |
| 9 | `phone` | text | yes |  |  |  |
| 10 | `source` | text | yes |  |  |  |
| 11 | `feedback` | text | yes |  |  |  |
| 12 | `comment` | text | yes |  |  |  |
| 13 | `salary` | numeric(12,2) | yes |  |  |  |
| 14 | `hiring_date` | date | yes |  |  |  |
| 15 | `created_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 16 | `created_at` | timestamptz | no | now() |  |  |
| 17 | `updated_at` | timestamptz | yes |  |  |  |

<details><summary>Indexes (1)</summary>

- `INDEX hiring_schedule_dates_idx USING btree (interview_date, calling_date)`

</details>

### hr_deduction_rules

Lateness/absence deduction rules (time windows and factors).

Primary key: `id` · Unique: `rule_key`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `rule_key` | text | no |  | UQ |  |
| 3 | `kind` | text | no |  |  | Allowed: `lateness`, `absence`, `unpaid_leave`, `custom` |
| 4 | `label` | text | no |  |  |  |
| 5 | `factor` | numeric | no | 0 |  |  |
| 6 | `end_minutes` | integer | yes |  |  |  |
| 7 | `active` | boolean | no | true |  |  |
| 8 | `sort_order` | integer | no | 0 |  |  |
| 9 | `created_at` | timestamptz | no | now() |  |  |
| 10 | `start_minutes` | integer | yes |  |  |  |
| 11 | `penalty_type` | text | no | 'days'::text |  | Allowed: `days`, `amount` |

<details><summary>Indexes (1)</summary>

- `UNIQUE INDEX hr_deduction_rules_rule_key_key USING btree (rule_key)`

</details>

### hr_payroll_rules

Payroll rules that generate deductions/bonuses.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `name` | text | no |  |  |  |
| 3 | `effect` | text | no |  |  | Allowed: `deduction`, `bonus` |
| 4 | `trigger` | text | no |  |  |  |
| 5 | `params` | jsonb | no | '{}'::jsonb |  |  |
| 6 | `amount_type` | text | no |  |  | Allowed: `daily_rate`, `hourly_rate`, `fixed`, `percent_base` |
| 7 | `amount` | numeric | no |  |  |  |
| 8 | `roles` | text[] | no | '{}'::text[] |  |  |
| 9 | `staff_ids` | int4[] | no | '{}'::integer[] |  |  |
| 10 | `free_count` | integer | no | 0 |  |  |
| 11 | `cap_amount` | numeric | yes |  |  |  |
| 12 | `effective_from` | date | yes |  |  |  |
| 13 | `effective_to` | date | yes |  |  |  |
| 14 | `active` | boolean | no | true |  |  |
| 15 | `notes` | text | yes |  |  |  |
| 16 | `sort_order` | integer | no | 100 |  |  |
| 17 | `created_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 18 | `created_at` | timestamptz | no | now() |  |  |
| 19 | `updated_at` | timestamptz | no | now() |  |  |

Other rules (CHECK):
- `CHECK ((amount > (0)::numeric))`
- `CHECK (((cap_amount IS NULL) OR (cap_amount > (0)::numeric)))`
- `CHECK ((free_count >= 0))`

### ops_attendance

Operations staff attendance photos with location.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `staff_id` | integer | no |  | FK → `staff_users.id` (cascade) |  |
| 3 | `kind` | varchar(10) | no |  |  | Allowed: `in`, `out` |
| 4 | `photo_url` | text | no |  |  |  |
| 5 | `lat` | numeric | yes |  |  |  |
| 6 | `lng` | numeric | yes |  |  |  |
| 7 | `created_at` | timestamptz | no | now() |  |  |

<details><summary>Indexes (1)</summary>

- `INDEX ops_attendance_staff_idx USING btree (staff_id, created_at DESC)`

</details>

### salary_deductions

Salary deductions for the employees table.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `employee_id` | integer | no |  | FK → `employees.id` (no action) |  |
| 3 | `amount` | numeric(14,2) | no |  |  |  |
| 4 | `reason` | varchar(255) | no |  |  |  |
| 5 | `deduction_date` | date | no |  |  |  |
| 6 | `system_type` | varchar(50) | no |  |  | Allowed: `delay`, `performance` |
| 7 | `created_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 8 | `created_at` | timestamptz | yes | now() |  |  |

### staff_attendance

Daily attendance per staff member (status, check-in/out, deduction).

Primary key: `id` · Unique: `staff_user_id` + `work_date`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `staff_user_id` | integer | no |  | FK → `staff_users.id` (cascade) |  |
| 3 | `work_date` | date | no |  |  |  |
| 4 | `status` | varchar(20) | no |  |  | Allowed: `on_time`, `late`, `no_show`, `day_off` |
| 5 | `check_in` | varchar(8) | yes |  |  |  |
| 6 | `check_out` | varchar(8) | yes |  |  |  |
| 7 | `deduction_amount` | numeric(14,2) | no | 0 |  |  |
| 8 | `notified` | boolean | yes |  |  |  |
| 9 | `notes` | text | yes |  |  |  |
| 10 | `created_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 11 | `updated_at` | timestamptz | no | now() |  |  |

<details><summary>Indexes (2)</summary>

- `INDEX staff_attendance_date_idx USING btree (work_date DESC, staff_user_id)`
- `UNIQUE INDEX staff_attendance_staff_user_id_work_date_key USING btree (staff_user_id, work_date)`

</details>

### staff_clock_events

Individual clock-in/out events with site and passkey.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `staff_user_id` | integer | no |  | FK → `staff_users.id` (cascade) |  |
| 3 | `work_date` | date | no |  |  |  |
| 4 | `kind` | text | no |  |  | Allowed: `in`, `out` |
| 5 | `source` | text | no | 'biometric'::text |  | Allowed: `biometric`, `left_area`, `hr`, `shift_end` |
| 6 | `at` | timestamptz | no | now() |  |  |
| 7 | `lat` | float8 | yes |  |  |  |
| 8 | `lng` | float8 | yes |  |  |  |
| 9 | `accuracy_m` | float8 | yes |  |  |  |
| 10 | `distance_m` | float8 | yes |  |  |  |
| 11 | `site_id` | integer | yes |  | FK → `attendance_sites.id` (no action) |  |
| 12 | `user_agent` | text | yes |  |  |  |
| 13 | `credential_id` | text | yes |  |  |  |

<details><summary>Indexes (1)</summary>

- `INDEX staff_clock_events_staff_day_idx USING btree (staff_user_id, work_date, at)`

</details>

### staff_emergency_holidays

Company-wide emergency holidays.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `start_date` | date | no |  |  |  |
| 3 | `end_date` | date | no |  |  |  |
| 4 | `reason` | text | no |  |  |  |
| 5 | `applies_to` | text | no | 'all'::text |  | Allowed: `all`, `roles`, `staff` |
| 6 | `roles` | text[] | no | '{}'::text[] |  |  |
| 7 | `staff_ids` | int4[] | no | '{}'::integer[] |  |  |
| 8 | `created_by` | integer | yes |  | FK → `staff_users.id` (no action) |  |
| 9 | `created_at` | timestamptz | no | now() |  |  |

Other rules (CHECK):
- `CHECK ((end_date >= start_date))`
- `CHECK (((length(btrim(reason)) >= 3) AND (length(btrim(reason)) <= 300)))`

<details><summary>Indexes (1)</summary>

- `INDEX staff_emergency_holidays_dates_idx USING btree (start_date, end_date)`

</details>

### staff_excuse_grants

Extra excuses granted to a staff member for a pay cycle.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `staff_user_id` | integer | no |  | FK → `staff_users.id` (cascade) |  |
| 3 | `cycle_key` | text | no |  |  |  |
| 4 | `extra` | integer | no | 1 |  |  |
| 5 | `reason` | text | yes |  |  |  |
| 6 | `created_by` | integer | yes |  |  |  |
| 7 | `created_at` | timestamptz | no | now() |  |  |

Other rules (CHECK):
- `CHECK ((extra > 0))`

<details><summary>Indexes (1)</summary>

- `INDEX staff_excuse_grants_staff_cycle_idx USING btree (staff_user_id, cycle_key)`

</details>

### staff_leave_requests

Holiday, excuse and mission requests with their approval steps.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `staff_user_id` | integer | no |  | FK → `staff_users.id` (cascade) |  |
| 3 | `leave_type` | varchar(50) | no | 'holiday'::character varying |  | Allowed: `casual`, `annual`, `early_leave`, `paid_excuse`, `unpaid_excuse`, `sick`, `holiday`, `day_off`, `unpaid`, `mission`, `meeting` |
| 4 | `start_date` | date | no |  |  |  |
| 5 | `end_date` | date | no |  |  |  |
| 6 | `days` | integer | no |  |  |  |
| 7 | `reason` | text | yes |  |  |  |
| 8 | `status` | varchar(20) | no | 'pending'::character varying |  | Allowed: `pending`, `approved`, `rejected` |
| 9 | `reviewed_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 10 | `reviewed_at` | timestamptz | yes |  |  |  |
| 11 | `review_note` | text | yes |  |  |  |
| 12 | `created_at` | timestamptz | yes | now() |  |  |
| 13 | `needs_manager_approval` | boolean | no | true |  |  |
| 14 | `needs_hr_approval` | boolean | no | true |  |  |
| 15 | `manager_reviewed_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 16 | `manager_reviewed_at` | timestamptz | yes |  |  |  |
| 17 | `hr_reviewed_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 18 | `hr_reviewed_at` | timestamptz | yes |  |  |  |
| 19 | `start_time` | time without time zone | yes |  |  |  |
| 20 | `end_time` | time without time zone | yes |  |  |  |
| 21 | `hours` | numeric(6,2) | yes |  |  |  |

Other rules (CHECK):
- `CHECK ((end_date >= start_date))`
- `CHECK ((days >= 1))`

<details><summary>Indexes (2)</summary>

- `INDEX staff_leave_requests_staff_idx USING btree (staff_user_id, start_date DESC)`
- `INDEX staff_leave_requests_status_idx USING btree (status, created_at DESC)`

</details>

### staff_loan_requests

Salary loan requests with approval steps; the approved loan becomes a salary deduction.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `staff_user_id` | integer | no |  | FK → `staff_users.id` (cascade) |  |
| 3 | `amount` | numeric(14,2) | no |  |  |  |
| 4 | `reason` | text | yes |  |  |  |
| 5 | `status` | varchar(20) | no | 'pending'::character varying |  | Allowed: `pending`, `approved`, `rejected` |
| 6 | `deduct_year` | integer | yes |  |  |  |
| 7 | `deduct_month` | integer | yes |  |  |  |
| 8 | `deduction_id` | integer | yes |  | FK → `staff_salary_deductions.id` (set null) |  |
| 9 | `reviewed_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 10 | `reviewed_at` | timestamptz | yes |  |  |  |
| 11 | `review_note` | text | yes |  |  |  |
| 12 | `created_at` | timestamptz | yes | now() |  |  |
| 13 | `needs_manager_approval` | boolean | no | true |  |  |
| 14 | `needs_hr_approval` | boolean | no | true |  |  |
| 15 | `manager_reviewed_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 16 | `manager_reviewed_at` | timestamptz | yes |  |  |  |
| 17 | `hr_reviewed_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 18 | `hr_reviewed_at` | timestamptz | yes |  |  |  |
| 19 | `needs_finance_approval` | boolean | no | true |  |  |
| 20 | `finance_reviewed_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 21 | `finance_reviewed_at` | timestamptz | yes |  |  |  |

Other rules (CHECK):
- `CHECK (((amount)::double precision > (0)::double precision))`
- `CHECK (((deduct_month IS NULL) OR ((deduct_month >= 1) AND (deduct_month <= 12))))`

<details><summary>Indexes (3)</summary>

- `INDEX idx_staff_loan_finance_pending USING btree (status, finance_reviewed_by) WHERE ((status)::text = 'pending'::text)`
- `INDEX staff_loan_requests_staff_idx USING btree (staff_user_id, created_at DESC)`
- `INDEX staff_loan_requests_status_idx USING btree (status, created_at DESC)`

</details>

### staff_payroll_entries

Monthly payroll per staff member: base, deductions, bonuses, net, paid.

Primary key: `id` · Unique: `staff_user_id` + `period_year` + `period_month`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `staff_user_id` | integer | no |  | FK → `staff_users.id` (cascade) |  |
| 3 | `period_year` | integer | no |  |  |  |
| 4 | `period_month` | integer | no |  |  |  |
| 5 | `base_salary` | numeric(14,2) | no |  |  |  |
| 6 | `deductions` | numeric(14,2) | no | 0 |  |  |
| 7 | `net_pay` | numeric(14,2) | no |  |  |  |
| 8 | `status` | varchar(20) | no | 'paid'::character varying |  | Allowed: `draft`, `paid` |
| 9 | `paid_at` | timestamptz | yes |  |  |  |
| 10 | `paid_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 11 | `notes` | text | yes |  |  |  |
| 12 | `created_at` | timestamptz | yes | now() |  |  |
| 13 | `bonuses` | numeric(14,2) | no | 0 |  |  |

Other rules (CHECK):
- `CHECK (((period_month >= 1) AND (period_month <= 12)))`

<details><summary>Indexes (2)</summary>

- `INDEX staff_payroll_entries_period_idx USING btree (period_year, period_month)`
- `UNIQUE INDEX staff_payroll_entries_staff_user_id_period_year_period_mont_key USING btree (staff_user_id, period_year, period_month)`

</details>

### staff_push_tokens

Push notification tokens for staff devices.

Primary key: `id` · Unique: `token`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `staff_user_id` | integer | no |  | FK → `staff_users.id` (cascade) |  |
| 3 | `token` | text | no |  | UQ |  |
| 4 | `platform` | text | yes |  |  |  |
| 5 | `created_at` | timestamptz | no | now() |  |  |
| 6 | `last_seen_at` | timestamptz | no | now() |  |  |

Other rules (CHECK):
- `CHECK ((token ~ '^(Exponent\|Expo)PushToken\[[A-Za-z0-9_-]+\]$'::text))`

<details><summary>Indexes (2)</summary>

- `UNIQUE INDEX staff_push_tokens_token_key USING btree (token)`
- `INDEX staff_push_tokens_user_idx USING btree (staff_user_id)`

</details>

### staff_salary_bonuses

Salary bonuses (including from KPI targets).

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `staff_user_id` | integer | no |  | FK → `staff_users.id` (cascade) |  |
| 3 | `amount` | numeric(14,2) | no |  |  |  |
| 4 | `reason` | varchar(255) | no |  |  |  |
| 5 | `bonus_date` | date | no | CURRENT_DATE |  |  |
| 6 | `created_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 7 | `created_at` | timestamptz | yes | now() |  |  |
| 8 | `rule_id` | integer | yes |  | FK → `hr_payroll_rules.id` (set null) |  |
| 9 | `rule_period` | text | yes |  |  |  |

Other rules (CHECK):
- `CHECK (((amount)::double precision > (0)::double precision))`

<details><summary>Indexes (2)</summary>

- `INDEX staff_salary_bonuses_rule_idx USING btree (rule_period, rule_id)`
- `INDEX staff_salary_bonuses_staff_date_idx USING btree (staff_user_id, bonus_date DESC)`

</details>

### staff_salary_deductions

Salary deductions and penalties (lateness, absence, loans, …).

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `staff_user_id` | integer | no |  | FK → `staff_users.id` (cascade) |  |
| 3 | `amount` | numeric(14,2) | no |  |  |  |
| 4 | `reason` | varchar(255) | no |  |  |  |
| 5 | `deduction_date` | date | no | CURRENT_DATE |  |  |
| 6 | `category` | varchar(50) | no | 'other'::character varying |  | Allowed: `lateness`, `absence`, `delay`, `performance`, `advance`, `other`, `loan`, `wfh`, `penalty`, `early_leave`, `weekly_hours` |
| 7 | `created_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 8 | `created_at` | timestamptz | yes | now() |  |  |
| 9 | `arrival_time` | time without time zone | yes |  |  |  |
| 10 | `notified` | boolean | yes |  |  |  |
| 11 | `daily_rate` | real | yes |  |  |  |
| 12 | `days_factor` | real | yes |  |  |  |
| 13 | `rule_id` | integer | yes |  | FK → `hr_payroll_rules.id` (set null) |  |
| 14 | `rule_period` | text | yes |  |  |  |

Other rules (CHECK):
- `CHECK (((amount)::double precision > (0)::double precision))`

<details><summary>Indexes (2)</summary>

- `INDEX staff_salary_deductions_rule_idx USING btree (rule_period, rule_id)`
- `INDEX staff_salary_deductions_staff_date_idx USING btree (staff_user_id, deduction_date DESC)`

</details>

### staff_task_comments

Comments on staff tasks.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `task_id` | integer | no |  | FK → `staff_tasks.id` (cascade) |  |
| 3 | `author_id` | integer | no |  | FK → `staff_users.id` (cascade) |  |
| 4 | `body` | text | no |  |  |  |
| 5 | `created_at` | timestamptz | no | now() |  |  |

Other rules (CHECK):
- `CHECK ((btrim(body) <> ''::text))`

<details><summary>Indexes (1)</summary>

- `INDEX staff_task_comments_task_id_idx USING btree (task_id, created_at)`

</details>

### staff_tasks

Tasks assigned to staff members, with completion proof.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `assignee_id` | integer | no |  | FK → `staff_users.id` (no action) |  |
| 3 | `created_by` | integer | no |  | FK → `staff_users.id` (no action) |  |
| 4 | `title` | varchar(255) | no |  |  |  |
| 5 | `description` | text | yes |  |  |  |
| 6 | `deadline` | date | no |  |  |  |
| 7 | `created_at` | timestamptz | yes | now() |  |  |
| 8 | `completed_at` | timestamptz | yes |  |  |  |
| 9 | `completed_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 10 | `completion_comment` | text | yes |  |  |  |
| 11 | `completion_photo_url` | text | yes |  |  |  |

<details><summary>Indexes (3)</summary>

- `INDEX staff_tasks_assignee_idx USING btree (assignee_id, deadline)`
- `INDEX staff_tasks_created_by_idx USING btree (created_by)`
- `INDEX staff_tasks_open_assignee_idx USING btree (assignee_id, deadline) WHERE (completed_at IS NULL)`

</details>

### staff_user_managers

Extra managers for staff with more than one manager.

Primary key: `staff_user_id` + `manager_id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `staff_user_id` | integer | no |  | PK<br>FK → `staff_users.id` (cascade) |  |
| 2 | `manager_id` | integer | no |  | PK<br>FK → `staff_users.id` (cascade) |  |
| 3 | `created_at` | timestamptz | no | now() |  |  |

Other rules (CHECK):
- `CHECK ((staff_user_id <> manager_id))`

<details><summary>Indexes (1)</summary>

- `INDEX staff_user_managers_manager_id_idx USING btree (manager_id)`

</details>

### staff_users

Every staff login (and owners, role owner): role, department, manager, salary, leave balances, commission %. Referenced by most tables (who created, approved or owns what).

Primary key: `id` · Unique: `email`; `username`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `username` | varchar(255) | no |  | UQ |  |
| 3 | `password_hash` | varchar(255) | no |  |  |  |
| 4 | `email` | varchar(255) | yes |  | UQ |  |
| 5 | `full_name` | varchar(255) | no |  |  |  |
| 6 | `role` | varchar(50) | no |  |  | Role. role = owner marks a property owner (owners are staff_users rows). · Allowed: `admin`, `reservations`, `reservations_web`, `reservations_manual`, `reservations_manager`, `unit_acquisition_agent`, `unit_acquisition_manager`, `operations`, `operations_supervisor`, `resale`, `resale_manager`, `finance`, `finance_manager`, `hr`, `hr_supervisor`, `owners_relations`, `owner`, `marketing_pr`, `web_developer` |
| 7 | `sales_commission_pct` | real | yes | 0 |  |  |
| 8 | `operation_specialist_pct` | real | yes | 0 |  |  |
| 9 | `operation_manager_pct` | real | yes | 0 |  |  |
| 10 | `reservation_manager_pct` | real | yes | 0 |  |  |
| 11 | `petty_cash_location` | varchar(100) | yes |  |  |  |
| 12 | `is_active` | integer | yes | 1 |  |  |
| 13 | `created_at` | timestamptz | yes | now() |  |  |
| 14 | `updated_at` | timestamptz | yes | now() |  |  |
| 15 | `staff_code` | varchar(20) | yes |  |  |  |
| 16 | `base_salary` | numeric(14,2) | yes | 0 |  |  |
| 17 | `pending_base_salary` | numeric(14,2) | yes |  |  |  |
| 18 | `salary_change_status` | varchar(20) | yes | 'none'::character varying |  | Allowed: `none`, `pending`, `approved`, `rejected` |
| 19 | `is_first_login` | integer | no | 0 |  |  |
| 20 | `leave_casual_days` | integer | no | 0 |  |  |
| 21 | `leave_annual_days` | integer | no | 0 |  |  |
| 22 | `holiday_access` | varchar(20) | no | 'auto'::character varying |  | Allowed: `auto`, `granted`, `denied` |
| 23 | `manager_id` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 24 | `leave_unpaid_days` | integer | no | 0 |  |  |
| 25 | `office_attendance_exempt` | boolean | no | false |  |  |
| 26 | `auth_token_version` | integer | no | 0 |  |  |
| 27 | `days_off` | text[] | no | '{}'::text[] |  |  |
| 28 | `page_access` | jsonb | yes |  |  |  |
| 29 | `legacy_staff_code` | varchar(40) | yes |  |  |  |
| 30 | `shift_start` | time without time zone | no | '11:00:00'::time without time zone |  |  |
| 31 | `shift_end` | time without time zone | no | '19:00:00'::time without time zone |  |  |
| 32 | `pay_basis` | text | no | 'shift'::text |  | Allowed: `shift`, `weekly_hours` |
| 33 | `weekly_hours` | numeric(5,2) | yes |  |  |  |
| 34 | `weekly_hours_since` | date | yes |  |  |  |
| 35 | `hire_date` | date | yes |  |  |  |

Other rules (CHECK):
- `CHECK (((manager_id IS NULL) OR (manager_id <> id)))`
- `CHECK ((shift_end > shift_start))`
- `CHECK (((pay_basis <> 'weekly_hours'::text) OR ((weekly_hours IS NOT NULL) AND (weekly_hours > (0)::numeric) AND (weekly_hours <= (84)::numeric))))`

<details><summary>Indexes (4)</summary>

- `UNIQUE INDEX staff_users_email_key USING btree (email)`
- `INDEX staff_users_manager_id_idx USING btree (manager_id)`
- `UNIQUE INDEX staff_users_staff_code_uidx USING btree (staff_code) WHERE (staff_code IS NOT NULL)`
- `UNIQUE INDEX staff_users_username_key USING btree (username)`

</details>

### staff_webauthn_credentials

Passkeys for staff sign-in / clock-in.

Primary key: `id` · Unique: `credential_id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `staff_user_id` | integer | no |  | FK → `staff_users.id` (cascade) |  |
| 3 | `credential_id` | text | no |  | UQ |  |
| 4 | `public_key` | text | no |  |  |  |
| 5 | `counter` | bigint | no | 0 |  |  |
| 6 | `transports` | text[] | no | '{}'::text[] |  |  |
| 7 | `device_label` | text | yes |  |  |  |
| 8 | `created_at` | timestamptz | no | now() |  |  |
| 9 | `last_used_at` | timestamptz | yes |  |  |  |

<details><summary>Indexes (2)</summary>

- `UNIQUE INDEX staff_webauthn_credentials_credential_id_key USING btree (credential_id)`
- `INDEX staff_webauthn_credentials_staff_idx USING btree (staff_user_id)`

</details>

### staff_wfh_requests

Work-from-home requests with approval steps.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `staff_user_id` | integer | no |  | FK → `staff_users.id` (cascade) |  |
| 3 | `work_date` | date | no |  |  |  |
| 4 | `reason` | text | yes |  |  |  |
| 5 | `status` | varchar(20) | no | 'pending'::character varying |  | Allowed: `pending`, `approved`, `rejected` |
| 6 | `deduction_id` | integer | yes |  | FK → `staff_salary_deductions.id` (set null) |  |
| 7 | `reviewed_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 8 | `reviewed_at` | timestamptz | yes |  |  |  |
| 9 | `review_note` | text | yes |  |  |  |
| 10 | `created_at` | timestamptz | yes | now() |  |  |
| 11 | `needs_manager_approval` | boolean | no | true |  |  |
| 12 | `needs_hr_approval` | boolean | no | true |  |  |
| 13 | `manager_reviewed_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 14 | `manager_reviewed_at` | timestamptz | yes |  |  |  |
| 15 | `hr_reviewed_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 16 | `hr_reviewed_at` | timestamptz | yes |  |  |  |

<details><summary>Indexes (2)</summary>

- `INDEX staff_wfh_requests_staff_idx USING btree (staff_user_id, work_date DESC)`
- `INDEX staff_wfh_requests_status_idx USING btree (status, work_date DESC)`

</details>

### tasks

General task list.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `title` | varchar(255) | no |  |  |  |
| 3 | `description` | text | yes |  |  |  |
| 4 | `priority` | varchar(50) | no |  |  | Allowed: `low`, `medium`, `high`, `urgent` |
| 5 | `status` | varchar(50) | no |  |  | Allowed: `not_started`, `in_progress`, `done` |
| 6 | `assigned_to` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 7 | `created_by` | integer | no |  | FK → `staff_users.id` (no action) |  |
| 8 | `due_date` | date | yes |  |  |  |
| 9 | `created_at` | timestamptz | yes | now() |  |  |
| 10 | `updated_at` | timestamptz | yes | now() |  |  |

---

## KPIs and scorecards

Targets, checklists and weekly department scorecards.

| Table | Purpose |
|---|---|
| [`kpi_checklist_assignees`](#kpi_checklist_assignees) | Who must complete a checklist. |
| [`kpi_checklist_items`](#kpi_checklist_items) | Items on a checklist. |
| [`kpi_checklist_ticks`](#kpi_checklist_ticks) | Checklist items ticked per person per day. |
| [`kpi_checklists`](#kpi_checklists) | Daily checklists tied to a target. |
| [`kpi_scorecard_entries`](#kpi_scorecard_entries) | Weekly values per scorecard measure. |
| [`kpi_scorecard_items`](#kpi_scorecard_items) | Measures on a scorecard (goal, basis, owner). |
| [`kpi_scorecard_members`](#kpi_scorecard_members) | Staff on a scorecard. |
| [`kpi_scorecards`](#kpi_scorecards) | Department scorecards. |
| [`kpi_target_assignees`](#kpi_target_assignees) | Who a target applies to, and the bonus applied. |
| [`kpi_targets`](#kpi_targets) | KPI targets (metric, period, goal, bonus). |

### kpi_checklist_assignees

Who must complete a checklist.

Primary key: `checklist_id` + `staff_user_id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `checklist_id` | integer | no |  | PK<br>FK → `kpi_checklists.id` (cascade) |  |
| 2 | `staff_user_id` | integer | no |  | PK<br>FK → `staff_users.id` (cascade) |  |

### kpi_checklist_items

Items on a checklist.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `checklist_id` | integer | no |  | FK → `kpi_checklists.id` (cascade) |  |
| 3 | `label` | text | no |  |  |  |
| 4 | `sort_order` | integer | no | 0 |  |  |
| 5 | `active_from` | date | yes |  |  |  |
| 6 | `active_until` | date | yes |  |  |  |

### kpi_checklist_ticks

Checklist items ticked per person per day.

Primary key: `item_id` + `staff_user_id` + `work_date`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `item_id` | integer | no |  | PK<br>FK → `kpi_checklist_items.id` (cascade) |  |
| 2 | `staff_user_id` | integer | no |  | PK<br>FK → `staff_users.id` (cascade) |  |
| 3 | `work_date` | date | no |  | PK |  |
| 4 | `checked_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 5 | `checked_at` | timestamptz | no | now() |  |  |

<details><summary>Indexes (1)</summary>

- `INDEX kpi_checklist_ticks_staff_idx USING btree (staff_user_id, work_date)`

</details>

### kpi_checklists

Daily checklists tied to a target.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `target_id` | integer | no |  | FK → `kpi_targets.id` (cascade) |  |
| 3 | `title` | text | no |  |  |  |
| 4 | `weight_percent` | numeric | no |  |  |  |
| 5 | `created_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 6 | `created_at` | timestamptz | no | now() |  |  |

Other rules (CHECK):
- `CHECK (((weight_percent > (0)::numeric) AND (weight_percent <= (100)::numeric)))`

<details><summary>Indexes (1)</summary>

- `INDEX kpi_checklists_target_idx USING btree (target_id)`

</details>

### kpi_scorecard_entries

Weekly values per scorecard measure.

Primary key: `item_id` + `week`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `item_id` | integer | no |  | PK<br>FK → `kpi_scorecard_items.id` (cascade) |  |
| 2 | `week` | integer | no |  | PK |  |
| 3 | `value` | numeric | no |  |  |  |
| 4 | `source` | text | no | 'manual'::text |  | Allowed: `manual`, `auto` |
| 5 | `auto_value` | numeric | yes |  |  |  |
| 6 | `note` | text | yes |  |  |  |
| 7 | `entered_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 8 | `entered_at` | timestamptz | no | now() |  |  |
| 9 | `checked_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 10 | `checked_at` | timestamptz | yes |  |  |  |
| 11 | `check_ok` | boolean | yes |  |  |  |
| 12 | `check_note` | text | yes |  |  |  |

Other rules (CHECK):
- `CHECK ((week >= 1))`

<details><summary>Indexes (1)</summary>

- `INDEX kpi_scorecard_entries_week_idx USING btree (week)`

</details>

### kpi_scorecard_items

Measures on a scorecard (goal, basis, owner).

Primary key: `id` · Unique: `scorecard_id` + `item_no`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `scorecard_id` | integer | no |  | FK → `kpi_scorecards.id` (cascade) |  |
| 3 | `item_no` | integer | no |  |  |  |
| 4 | `section` | text | no |  |  |  |
| 5 | `label` | text | no |  |  |  |
| 6 | `definition` | text | yes |  |  |  |
| 7 | `data_source` | text | yes |  |  |  |
| 8 | `direction` | text | no |  |  | Allowed: `>=`, `<=` |
| 9 | `target` | numeric | yes |  |  |  |
| 10 | `from_week` | integer | no |  |  |  |
| 11 | `to_week` | integer | no |  |  |  |
| 12 | `weight` | integer | no |  |  |  |
| 13 | `basis` | text | yes |  |  | Allowed: `A`, `V`, `C`, `U` |
| 14 | `basis_note` | text | yes |  |  |  |
| 15 | `frequency` | text | no |  |  | Allowed: `weekly`, `monthly`, `quarterly` |
| 16 | `auto_source` | text | yes |  |  |  |
| 17 | `archived` | boolean | no | false |  |  |

Other rules (CHECK):
- `CHECK ((to_week >= from_week))`
- `CHECK ((from_week >= 1))`
- `CHECK (((weight >= 1) AND (weight <= 5)))`

<details><summary>Indexes (2)</summary>

- `INDEX kpi_scorecard_items_card_idx USING btree (scorecard_id)`
- `UNIQUE INDEX kpi_scorecard_items_scorecard_id_item_no_key USING btree (scorecard_id, item_no)`

</details>

### kpi_scorecard_members

Staff on a scorecard.

Primary key: `scorecard_id` + `staff_user_id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `scorecard_id` | integer | no |  | PK<br>FK → `kpi_scorecards.id` (cascade) |  |
| 2 | `staff_user_id` | integer | no |  | PK<br>FK → `staff_users.id` (cascade) |  |
| 3 | `added_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 4 | `added_at` | timestamptz | no | now() |  |  |

<details><summary>Indexes (1)</summary>

- `INDEX kpi_scorecard_members_staff_idx USING btree (staff_user_id)`

</details>

### kpi_scorecards

Department scorecards.

Primary key: `id` · Unique: `title`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `title` | text | no |  | UQ |  |
| 3 | `owner_note` | text | yes |  |  |  |
| 4 | `starts_on` | date | no |  |  |  |
| 5 | `weeks` | integer | no |  |  |  |
| 6 | `created_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 7 | `created_at` | timestamptz | no | now() |  |  |
| 8 | `updated_at` | timestamptz | no | now() |  |  |

Other rules (CHECK):
- `CHECK ((EXTRACT(dow FROM starts_on) = (0)::numeric))`
- `CHECK (((weeks >= 1) AND (weeks <= 60)))`

<details><summary>Indexes (1)</summary>

- `UNIQUE INDEX kpi_scorecards_title_key USING btree (title)`

</details>

### kpi_target_assignees

Who a target applies to, and the bonus applied.

Primary key: `id` · Unique: `target_id` + `staff_user_id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `target_id` | integer | no |  | FK → `kpi_targets.id` (cascade) |  |
| 3 | `staff_user_id` | integer | no |  | FK → `staff_users.id` (cascade) |  |
| 4 | `applied_bonus_id` | integer | yes |  | FK → `staff_salary_bonuses.id` (set null) |  |
| 5 | `applied_at` | timestamptz | yes |  |  |  |
| 6 | `applied_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |

<details><summary>Indexes (2)</summary>

- `INDEX kpi_target_assignees_staff_idx USING btree (staff_user_id)`
- `UNIQUE INDEX kpi_target_assignees_target_id_staff_user_id_key USING btree (target_id, staff_user_id)`

</details>

### kpi_targets

KPI targets (metric, period, goal, bonus).

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `metric` | text | no |  |  | Allowed: `reservations`, `unit_acquisitions`, `reviews`, `check_ins` |
| 3 | `target_value` | numeric | no |  |  |  |
| 4 | `reward_amount` | numeric(14,2) | yes |  |  |  |
| 5 | `min_percent` | real | no | 0 |  |  |
| 6 | `starts_on` | date | no |  |  |  |
| 7 | `deadline` | date | no |  |  |  |
| 8 | `created_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 9 | `created_at` | timestamptz | no | now() |  |  |
| 10 | `measure` | text | no | 'count'::text |  | Allowed: `count`, `value`, `average` |
| 11 | `weight` | integer | no | 1 |  |  |
| 12 | `title` | text | yes |  |  |  |
| 13 | `notes` | text | yes |  |  |  |

Other rules (CHECK):
- `CHECK ((deadline >= starts_on))`
- `CHECK (((min_percent >= (0)::double precision) AND (min_percent <= (100)::double precision)))`
- `CHECK ((target_value > (0)::numeric))`
- `CHECK (((weight >= 1) AND (weight <= 5)))`

<details><summary>Indexes (1)</summary>

- `INDEX kpi_targets_deadline_idx USING btree (deadline DESC)`

</details>

---

## System, site and audit

Settings, audit trail, notifications, documents, website content and housekeeping jobs.

| Table | Purpose |
|---|---|
| [`audit_log`](#audit_log) | Audit trail of staff actions (entity, action, before/after). |
| [`data_cleaner_config`](#data_cleaner_config) | Settings for the data-retention cleanup job. |
| [`data_cleaner_runs`](#data_cleaner_runs) | History of data-retention cleanup runs. |
| [`documents`](#documents) | Uploaded documents attached to any record (entity_type + entity_id). |
| [`notifications`](#notifications) | In-app notifications to staff. |
| [`site_popup`](#site_popup) | The website popup (image, link, on/off). |
| [`site_settings`](#site_settings) | Website/app key/value settings. |

### audit_log

Audit trail of staff actions (entity, action, before/after).

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `user_id` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 3 | `action` | varchar(100) | no |  |  |  |
| 4 | `entity_type` | varchar(100) | yes |  |  |  |
| 5 | `entity_id` | text | yes |  |  |  |
| 6 | `details` | jsonb | yes | '{}'::jsonb |  |  |
| 7 | `created_at` | timestamptz | yes | now() |  |  |
| 8 | `reservation_id` | integer | yes |  | link → `reservations.id` (not enforced) |  |
| 9 | `unit_id` | uuid | yes |  | link → `units.id` (not enforced) |  |
| 10 | `unit_code` | text | yes |  |  |  |
| 11 | `actor_name` | text | yes |  |  |  |
| 12 | `actor_role` | text | yes |  |  |  |

<details><summary>Indexes (6)</summary>

- `INDEX idx_audit_log_action USING btree (action)`
- `INDEX idx_audit_log_created USING btree (created_at DESC, id DESC)`
- `INDEX idx_audit_log_reservation USING btree (reservation_id)`
- `INDEX idx_audit_log_unit USING btree (unit_id)`
- `INDEX idx_audit_log_unit_code USING btree (lower(unit_code))`
- `INDEX idx_audit_log_user_created USING btree (user_id, created_at DESC)`

</details>

Triggers: `audit_log_fill_target` (BEFORE INSERT)

### data_cleaner_config

Settings for the data-retention cleanup job.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | 1 | PK |  |
| 2 | `enabled` | boolean | no | true |  |  |
| 3 | `size_limit_mb` | integer | no | 500 |  |  |
| 4 | `rules` | jsonb | no | '{}'::jsonb |  |  |
| 5 | `updated_by` | integer | yes |  |  |  |
| 6 | `updated_at` | timestamptz | no | now() |  |  |

Other rules (CHECK):
- `CHECK ((id = 1))`

### data_cleaner_runs

History of data-retention cleanup runs.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `trigger` | text | no | 'auto'::text |  | Allowed: `auto`, `manual`, `tight` |
| 3 | `dry_run` | boolean | no | false |  |  |
| 4 | `started_at` | timestamptz | no | now() |  |  |
| 5 | `finished_at` | timestamptz | yes |  |  |  |
| 6 | `size_before` | bigint | yes |  |  |  |
| 7 | `size_after` | bigint | yes |  |  |  |
| 8 | `results` | jsonb | no | '{}'::jsonb |  |  |
| 9 | `error` | text | yes |  |  |  |
| 10 | `started_by` | integer | yes |  |  |  |

<details><summary>Indexes (1)</summary>

- `INDEX data_cleaner_runs_started_idx USING btree (started_at DESC)`

</details>

### documents

Uploaded documents attached to any record (entity_type + entity_id).

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `entity_type` | varchar(100) | no |  |  |  |
| 3 | `entity_id` | text | no |  |  |  |
| 4 | `filename` | text | no |  |  |  |
| 5 | `original_name` | varchar(255) | no |  |  |  |
| 6 | `file_size` | integer | yes |  |  |  |
| 7 | `mime_type` | varchar(100) | yes |  |  |  |
| 8 | `cloudinary_url` | text | yes |  |  |  |
| 9 | `created_by` | integer | no |  | FK → `staff_users.id` (no action) |  |
| 10 | `created_at` | timestamptz | yes | now() |  |  |

### notifications

In-app notifications to staff.

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | auto-number | PK |  |
| 2 | `user_id` | integer | yes |  | FK → `staff_users.id` (set null) |  |
| 3 | `type` | varchar(100) | no |  |  |  |
| 4 | `title` | varchar(255) | no |  |  |  |
| 5 | `message` | text | no |  |  |  |
| 6 | `is_read` | integer | yes | 0 |  |  |
| 7 | `entity_type` | varchar(100) | yes |  |  |  |
| 8 | `entity_id` | integer | yes |  |  |  |
| 9 | `created_at` | timestamptz | yes | now() |  |  |

### site_popup

The website popup (image, link, on/off).

Primary key: `id`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `id` | integer | no | 1 | PK |  |
| 2 | `image_url` | text | no |  |  |  |
| 3 | `link_url` | text | yes |  |  |  |
| 4 | `active` | boolean | no | true |  |  |
| 5 | `updated_at` | timestamptz | no | now() |  |  |
| 6 | `updated_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |

Other rules (CHECK):
- `CHECK ((id = 1))`

### site_settings

Website/app key/value settings.

Primary key: `key`

| # | Column | Type | Null | Default | Key / link | Notes |
|---|---|---|---|---|---|---|
| 1 | `key` | text | no |  | PK |  |
| 2 | `value` | jsonb | no | '{}'::jsonb |  |  |
| 3 | `updated_at` | timestamptz | no | now() |  |  |
| 4 | `updated_by` | integer | yes |  | FK → `staff_users.id` (set null) |  |

---

## Views

### inbox_users

```sql
SELECT su.id,
    COALESCE(NULLIF((su.full_name)::text, ''::text), (su.username)::text) AS name,
    su.role AS pms_role,
        CASE
            WHEN ((su.role)::text = 'admin'::text) THEN 'admin'::text
            WHEN (a.inbox_role IS NOT NULL) THEN NULLIF(a.inbox_role, 'none'::text)
            WHEN ((su.role)::text = 'reservations_manager'::text) THEN 'manager'::text
            WHEN ((su.role)::text = ANY ((ARRAY['reservations'::character varying, 'reservations_web'::character varying, 'reservations_manual'::character varying])::text[])) THEN 'agent'::text
            ELSE NULL::text
        END AS role,
        CASE
            WHEN (COALESCE(su.is_active, 0) = 1) THEN 1
            ELSE 0
        END AS active,
    COALESCE((a.in_rotation)::integer,
        CASE
            WHEN ((su.role)::text = ANY ((ARRAY['reservations'::character varying, 'reservations_web'::character varying, 'reservations_manual'::character varying])::text[])) THEN 1
            ELSE 0
        END) AS in_rotation,
    COALESCE(a.max_open, 30) AS max_open,
    COALESCE(a.presence, 'offline'::text) AS presence,
    a.last_seen_at,
    a.last_assigned_at,
    a.inbox_role AS role_override
   FROM (staff_users su
     LEFT JOIN inbox_agents a ON ((a.staff_user_id = su.id)));
```

### reservation_commission_review

```sql
SELECT id AS reservation_id,
    status,
    check_in,
    check_out,
    unit_id,
    sales_person_id,
    commission_snapshot_status,
        CASE
            WHEN (commission_snapshot IS NULL) THEN 'original rate unknown (confirmed before rate snapshots)'::text
            ELSE COALESCE(commission_review_reason, 'needs review'::text)
        END AS review_reason
   FROM reservations r
  WHERE (((status)::text = ANY ((ARRAY['confirmed'::character varying, 'checked_in'::character varying, 'checked_out'::character varying])::text[])) AND ((commission_snapshot IS NULL) OR (commission_snapshot_status = 'needs_review'::text)));
```

## Database functions

- `armor(bytea, text[], text[])`
- `armor(bytea)`
- `audit_log_fill_target()`
- `crypt(text, text)`
- `dearmor(text)`
- `decrypt(bytea, bytea, text)`
- `decrypt_iv(bytea, bytea, bytea, text)`
- `digest(bytea, text)`
- `digest(text, text)`
- `encrypt(bytea, bytea, text)`
- `encrypt_iv(bytea, bytea, bytea, text)`
- `ensure_wp_post_id()`
- `gen_random_bytes(integer)`
- `gen_random_uuid()`
- `gen_salt(text)`
- `gen_salt(text, integer)`
- `hmac(bytea, bytea, text)`
- `hmac(text, text, text)`
- `inbox_events_append_only()`
- `ledger_accounts_guard()`
- `ledger_approvals_guard()`
- `ledger_control_log_append_only()`
- `ledger_entries_guard()`
- `ledger_entries_insert_guard()`
- `ledger_entry_balance_check()`
- `ledger_has_approval(p_purpose text, p_subject text, approver integer)`
- `ledger_hmac_sha256(k bytea, msg bytea)`
- `ledger_identity_keys_guard()`
- `ledger_is_active_admin(staff_id integer)`
- `ledger_lines_guard()`
- `ledger_lines_insert_guard()`
- `ledger_no_truncate()`
- `ledger_periods_guard()`
- `ledger_policies_guard()`
- `ledger_policy_in_force(on_date date)`
- `ledger_posting_off_guard()`
- `ledger_posting_switch_guard()`
- `ledger_reconciliation_runs_append_only()`
- `ledger_report_source_guard()`
- `ledger_require_actor(claimed integer, what text)`
- `ledger_reversal_mirror_check()`
- `ledger_sync_custom_account()`
- `ledger_verified_actor()`
- `payments_flag_cash_review()`
- `pgp_armor_headers(text, OUT key text, OUT value text)`
- `pgp_key_id(bytea)`
- `pgp_pub_decrypt(bytea, bytea)`
- `pgp_pub_decrypt(bytea, bytea, text)`
- `pgp_pub_decrypt(bytea, bytea, text, text)`
- `pgp_pub_decrypt_bytea(bytea, bytea, text)`
- `pgp_pub_decrypt_bytea(bytea, bytea, text, text)`
- `pgp_pub_decrypt_bytea(bytea, bytea)`
- `pgp_pub_encrypt(text, bytea, text)`
- `pgp_pub_encrypt(text, bytea)`
- `pgp_pub_encrypt_bytea(bytea, bytea, text)`
- `pgp_pub_encrypt_bytea(bytea, bytea)`
- `pgp_sym_decrypt(bytea, text, text)`
- `pgp_sym_decrypt(bytea, text)`
- `pgp_sym_decrypt_bytea(bytea, text)`
- `pgp_sym_decrypt_bytea(bytea, text, text)`
- `pgp_sym_encrypt(text, text)`
- `pgp_sym_encrypt(text, text, text)`
- `pgp_sym_encrypt_bytea(bytea, text, text)`
- `pgp_sym_encrypt_bytea(bytea, text)`
- `reservation_commission_corrections_append_only()`
- `reservation_commission_snapshot()`
