-- Owner, 2026-11-29: the permanent (stored) ledger is not needed. Reports already use the live calculation.
-- Posting off (allowed without a signed identity; logged in ledger_control_log), and November simplified:
-- the books run from the 1 Nov openings, so the 25 Nov openings, the 24 Nov carry-forward and the 25 Nov
-- corrections (which only existed to match the stored ledger) are removed. Treasury balances do not change.
BEGIN;
SELECT set_config('app.control_reason', 'Owner decision 2026-11-29: permanent ledger not needed; reports stay on the live calculation', true);
UPDATE public.financial_settings SET value_text = 'off' WHERE key = 'ledger_posting';
DELETE FROM public.financial_manual_entries
WHERE (description LIKE 'Opening balance - %' AND entry_date = DATE '2026-11-25' AND notes LIKE 'Books from 25 Nov 2026 - %')
   OR notes IN ('Nov 2026 import - Cut-over to the posted 25 Nov opening entries', 'Nov 2026 import - Sheet balance at 24 Nov vs posted opening');
WITH l AS (SELECT debit_account_code a, amount v FROM public.financial_manual_entries UNION ALL SELECT credit_account_code, -amount FROM public.financial_manual_entries)
SELECT a, sum(v)::numeric(14,2) AS balance FROM l WHERE a IN ('101000','102000','103000','108002','302000') GROUP BY a ORDER BY a;
SELECT count(*) AS entries FROM public.financial_manual_entries;
SELECT key, value_text FROM public.financial_settings WHERE key IN ('ledger_posting','ledger_reports');
COMMIT;
