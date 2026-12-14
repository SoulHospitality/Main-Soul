-- One-approval rule, catch-up (requested 2026-12-14): holidays, excuses and loans that were
-- still pending under the old two-step rule but already have the line manager's approval are
-- approved on that approval by the job in src/jobs/oneApprovalCatchUp.js (WFH is not included).
-- This migration only takes the backups and the job marker; it changes no request.

CREATE TABLE IF NOT EXISTS public.one_time_jobs (
  name        text PRIMARY KEY,
  started_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  result      jsonb
);
ALTER TABLE public.one_time_jobs ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.one_time_jobs IS 'Server jobs that must run once (claimed by name), with their outcome.';

-- Backups, taken before the job runs: the requests it may approve, and the leave balances it may charge.
CREATE TABLE IF NOT EXISTS public.backup_20261214_one_approval_leave AS
  SELECT * FROM public.staff_leave_requests
  WHERE status = 'pending' AND manager_reviewed_by IS NOT NULL
    AND needs_hr_approval AND hr_reviewed_by IS NULL;

CREATE TABLE IF NOT EXISTS public.backup_20261214_one_approval_loans AS
  SELECT * FROM public.staff_loan_requests
  WHERE status = 'pending' AND manager_reviewed_by IS NOT NULL
    AND ((needs_hr_approval AND hr_reviewed_by IS NULL)
      OR (needs_finance_approval AND finance_reviewed_by IS NULL));

CREATE TABLE IF NOT EXISTS public.backup_20261214_one_approval_balances AS
  SELECT id, leave_casual_days, leave_annual_days, now() AS taken_at
  FROM public.staff_users
  WHERE id IN (SELECT staff_user_id FROM public.backup_20261214_one_approval_leave);

ALTER TABLE public.backup_20261214_one_approval_leave ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.backup_20261214_one_approval_loans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.backup_20261214_one_approval_balances ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.backup_20261214_one_approval_leave IS 'Backup (2026-12-14) of pending holiday/excuse requests with a line-manager approval, before the one-approval catch-up.';
COMMENT ON TABLE public.backup_20261214_one_approval_loans IS 'Backup (2026-12-14) of pending loans with a line-manager approval, before the one-approval catch-up.';
COMMENT ON TABLE public.backup_20261214_one_approval_balances IS 'Backup (2026-12-14) of casual/annual leave balances of the staff in the leave backup, before the catch-up.';
