-- Hiring date on staff accounts. Additive only: existing staff keep a blank date until HR fills it in.

ALTER TABLE public.staff_users
  ADD COLUMN IF NOT EXISTS hire_date date;
