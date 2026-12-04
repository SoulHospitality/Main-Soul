-- 185: online-request clock (auto-assign after 1 hour, reminders, urgent after 6 hours, dates freed after a day)
-- and guest notifications (phones + an in-app list). Additive only: new nullable columns and new tables.

-- Backup first (the request clock starts changing open requests right after this migration): a copy of every open
-- online request and of recent guest housekeeping requests as they were before. Read-only; drop once no longer needed.
CREATE TABLE IF NOT EXISTS public.backup_open_requests_20261204 AS
  SELECT now() AS backed_up_at, b.* FROM public.bookings b WHERE b.status IN ('pending', 'held');
ALTER TABLE public.backup_open_requests_20261204 ENABLE ROW LEVEL SECURITY;
CREATE TABLE IF NOT EXISTS public.backup_guest_housekeeping_20261204 AS
  SELECT now() AS backed_up_at, t.* FROM public.housekeeping_tasks t
   WHERE t.source = 'guest_request' AND t.updated_at > now() - interval '2 days';
ALTER TABLE public.backup_guest_housekeeping_20261204 ENABLE ROW LEVEL SECURITY;

-- Online requests (bookings): when it was assigned and by whom, the reminder trail, and when its nights were freed.
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS assigned_at timestamptz;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS auto_assigned boolean NOT NULL DEFAULT false;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS reminder_count integer NOT NULL DEFAULT 0;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS last_reminder_at timestamptz;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS escalated_at timestamptz;
-- Set after a whole day without an answer: the nights stop blocking the calendar, the request stays.
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS dates_released_at timestamptz;
CREATE INDEX IF NOT EXISTS bookings_open_requests_idx ON public.bookings (status, assigned_sales_id)
  WHERE status IN ('pending', 'held');

-- Housekeeping requests: the last stage the guest was told about (scheduled / in_progress / done / cancelled).
ALTER TABLE public.housekeeping_tasks ADD COLUMN IF NOT EXISTS guest_notified_stage text;

-- Website / app chat: the signed-in guest who started it, so team replies can reach their phone.
ALTER TABLE public.chatbot_sessions ADD COLUMN IF NOT EXISTS profile_id uuid;

-- Guest phones (Expo push tokens), one row per phone; a phone that signs in as someone else moves to them.
CREATE TABLE IF NOT EXISTS public.guest_push_tokens (
  id serial PRIMARY KEY,
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  platform text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT guest_push_tokens_token_check CHECK (token ~ '^(Exponent|Expo)PushToken\[[A-Za-z0-9_-]+\]$')
);
CREATE INDEX IF NOT EXISTS guest_push_tokens_profile_idx ON public.guest_push_tokens (profile_id);
ALTER TABLE public.guest_push_tokens ENABLE ROW LEVEL SECURITY;

-- The guest's notification list in the app.
CREATE TABLE IF NOT EXISTS public.guest_notifications (
  id serial PRIMARY KEY,
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  booking_id uuid,
  dedupe_key text,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS guest_notifications_profile_idx ON public.guest_notifications (profile_id, created_at DESC);
-- One-time events (a check-in reminder for a booking) are sent once, even if the job runs twice.
CREATE UNIQUE INDEX IF NOT EXISTS guest_notifications_dedupe_idx ON public.guest_notifications (profile_id, dedupe_key)
  WHERE dedupe_key IS NOT NULL;
ALTER TABLE public.guest_notifications ENABLE ROW LEVEL SECURITY;
