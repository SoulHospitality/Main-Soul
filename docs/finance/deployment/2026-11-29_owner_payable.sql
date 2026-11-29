-- Owner, 2026-11-29: owner trust payable is 17,360.00 EGP; everything else is paid.
-- The November payments to owners (903,954.00) settled amounts owed before 1 Nov, so the 31 Oct position is recorded:
-- owed to owners at 31 Oct = 903,954.00 paid + 17,360.00 still owed = 921,314.00 (Dr retained earnings / Cr 202000).
BEGIN;
DELETE FROM public.financial_manual_entries WHERE notes = 'Nov 2026 import - Owner trust payable at 31 Oct (owner, 29 Nov)';
INSERT INTO public.financial_manual_entries (entry_type, misc_flow, description, amount, entry_date, notes, debit_account_code, credit_account_code)
SELECT 'journal', NULL, 'Opening balance 1 Nov 2026 - Owner Accounts Payable (owed to owners at 31 Oct)',
       17360.00 + SUM(CASE WHEN debit_account_code = '202000' THEN amount ELSE -amount END), DATE '2026-11-01',
       'Nov 2026 import - Owner trust payable at 31 Oct (owner, 29 Nov)', '302000', '202000'
FROM public.financial_manual_entries WHERE '202000' IN (debit_account_code, credit_account_code);
WITH l AS (SELECT debit_account_code a, amount v FROM public.financial_manual_entries UNION ALL SELECT credit_account_code, -amount FROM public.financial_manual_entries)
SELECT a, sum(v)::numeric(14,2) AS net_debit FROM l WHERE a IN ('202000','302000') GROUP BY a ORDER BY a;
COMMIT;
