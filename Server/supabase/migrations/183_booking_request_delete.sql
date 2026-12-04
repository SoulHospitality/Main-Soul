-- 183: staff can delete an online booking request (website or app) with a written reason. The row is kept: it is
-- hidden from Online requests and keeps who deleted it, when and why (the audit log has the same). Additive only.
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS deleted_by integer REFERENCES public.staff_users(id) ON DELETE SET NULL;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS delete_reason text;
