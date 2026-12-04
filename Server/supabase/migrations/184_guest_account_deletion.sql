-- 184: guests can delete their account from the app or the website. The profile keeps an empty shell marked
-- deleted (no name, email, phone or password); bookings and payments stay for accounting. Additive only.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
