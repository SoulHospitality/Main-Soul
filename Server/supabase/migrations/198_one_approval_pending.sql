-- One-approval rule, second pass (requested 2026-12-14): holidays, excuses, loans and now WFH
-- need one approval, from the line manager. Requests sent before the rule kept the HR Manager
-- step (and, for loans, the Financial Manager step) stored on them.
--  a) Pending requests the line manager has already approved are backed up here and approved by
--     the job in src/jobs/oneApprovalCatchUp.js (runPendingCatchUp), with the usual effects.
--  b) Pending requests still waiting for the line manager are backed up, then their HR and
--     Finance steps are switched off here, so the line manager's approval is the only one.
-- Requests with no line-manager step (HR only) already need a single approval and are left alone.

-- a) For the job.
CREATE TABLE IF NOT EXISTS public.backup_20261214b_pending_leave AS
  SELECT * FROM public.staff_leave_requests
  WHERE status = 'pending' AND needs_manager_approval IS NOT FALSE AND manager_reviewed_by IS NOT NULL
    AND needs_hr_approval IS NOT FALSE AND hr_reviewed_by IS NULL;

CREATE TABLE IF NOT EXISTS public.backup_20261214b_pending_loans AS
  SELECT * FROM public.staff_loan_requests
  WHERE status = 'pending' AND needs_manager_approval IS NOT FALSE AND manager_reviewed_by IS NOT NULL
    AND ((needs_hr_approval IS NOT FALSE AND hr_reviewed_by IS NULL)
      OR (needs_finance_approval IS NOT FALSE AND finance_reviewed_by IS NULL));

CREATE TABLE IF NOT EXISTS public.backup_20261214b_pending_wfh AS
  SELECT * FROM public.staff_wfh_requests
  WHERE status = 'pending' AND needs_manager_approval IS NOT FALSE AND manager_reviewed_by IS NOT NULL
    AND needs_hr_approval IS NOT FALSE AND hr_reviewed_by IS NULL;

-- Leave balances the job may charge.
CREATE TABLE IF NOT EXISTS public.backup_20261214b_pending_balances AS
  SELECT id, leave_casual_days, leave_annual_days, now() AS taken_at
  FROM public.staff_users
  WHERE id IN (SELECT staff_user_id FROM public.backup_20261214b_pending_leave);

-- b) Waiting for the line manager: back up, then switch the extra steps off.
CREATE TABLE IF NOT EXISTS public.backup_20261214b_waiting_leave AS
  SELECT * FROM public.staff_leave_requests
  WHERE status = 'pending' AND needs_manager_approval IS NOT FALSE AND manager_reviewed_by IS NULL
    AND needs_hr_approval IS NOT FALSE;

CREATE TABLE IF NOT EXISTS public.backup_20261214b_waiting_loans AS
  SELECT * FROM public.staff_loan_requests
  WHERE status = 'pending' AND needs_manager_approval IS NOT FALSE AND manager_reviewed_by IS NULL
    AND (needs_hr_approval IS NOT FALSE OR needs_finance_approval IS NOT FALSE);

CREATE TABLE IF NOT EXISTS public.backup_20261214b_waiting_wfh AS
  SELECT * FROM public.staff_wfh_requests
  WHERE status = 'pending' AND needs_manager_approval IS NOT FALSE AND manager_reviewed_by IS NULL
    AND needs_hr_approval IS NOT FALSE;

UPDATE public.staff_leave_requests r SET needs_hr_approval = false
WHERE r.id IN (SELECT id FROM public.backup_20261214b_waiting_leave)
  AND r.status = 'pending' AND r.manager_reviewed_by IS NULL;

UPDATE public.staff_loan_requests r SET needs_hr_approval = false, needs_finance_approval = false
WHERE r.id IN (SELECT id FROM public.backup_20261214b_waiting_loans)
  AND r.status = 'pending' AND r.manager_reviewed_by IS NULL;

UPDATE public.staff_wfh_requests r SET needs_hr_approval = false
WHERE r.id IN (SELECT id FROM public.backup_20261214b_waiting_wfh)
  AND r.status = 'pending' AND r.manager_reviewed_by IS NULL;

ALTER TABLE public.backup_20261214b_pending_leave ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.backup_20261214b_pending_loans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.backup_20261214b_pending_wfh ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.backup_20261214b_pending_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.backup_20261214b_waiting_leave ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.backup_20261214b_waiting_loans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.backup_20261214b_waiting_wfh ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.backup_20261214b_pending_leave IS 'Backup (2026-12-14) of pending holidays/excuses with the line manager''s approval, before the second one-approval catch-up.';
COMMENT ON TABLE public.backup_20261214b_pending_loans IS 'Backup (2026-12-14) of pending loans with the line manager''s approval, before the second one-approval catch-up.';
COMMENT ON TABLE public.backup_20261214b_pending_wfh IS 'Backup (2026-12-14) of pending WFH requests with the line manager''s approval, before the second one-approval catch-up.';
COMMENT ON TABLE public.backup_20261214b_pending_balances IS 'Backup (2026-12-14) of leave balances of the staff in backup_20261214b_pending_leave.';
COMMENT ON TABLE public.backup_20261214b_waiting_leave IS 'Backup (2026-12-14) of pending holidays/excuses waiting for the line manager, before their HR step was switched off.';
COMMENT ON TABLE public.backup_20261214b_waiting_loans IS 'Backup (2026-12-14) of pending loans waiting for the line manager, before their HR/Finance steps were switched off.';
COMMENT ON TABLE public.backup_20261214b_waiting_wfh IS 'Backup (2026-12-14) of pending WFH requests waiting for the line manager, before their HR step was switched off.';
