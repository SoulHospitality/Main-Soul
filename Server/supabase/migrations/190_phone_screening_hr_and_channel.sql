-- Phone Screening (the hiring sheet) gets the two columns HR keeps in their "data banks" sheet:
-- who called (HR) and where the candidate came from (Facebook, Linkedin, …). Additive only.

ALTER TABLE public.job_applications
  ADD COLUMN IF NOT EXISTS hr_name text,
  ADD COLUMN IF NOT EXISTS source_channel text;
