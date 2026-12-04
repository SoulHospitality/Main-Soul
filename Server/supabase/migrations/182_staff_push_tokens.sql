-- 182: phones that receive staff push notifications (Expo push tokens). One row per phone; a phone that signs in
-- as someone else moves to that person. Removed on sign-out and when Expo says the token is no longer valid.
-- Additive only.
CREATE TABLE IF NOT EXISTS public.staff_push_tokens (
  id serial PRIMARY KEY,
  staff_user_id integer NOT NULL REFERENCES public.staff_users(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  platform text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT staff_push_tokens_token_check CHECK (token ~ '^(Exponent|Expo)PushToken\[[A-Za-z0-9_-]+\]$')
);
CREATE INDEX IF NOT EXISTS staff_push_tokens_user_idx ON public.staff_push_tokens (staff_user_id);
-- The API is the only client (RLS on, no policies), like every other table.
ALTER TABLE public.staff_push_tokens ENABLE ROW LEVEL SECURITY;
