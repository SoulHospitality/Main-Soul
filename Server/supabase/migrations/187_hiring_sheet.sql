-- Hiring sheet: every job application is a row HR can complete, and HR can add headhunted candidates.
-- Additive only: existing rows keep their data (hr_status defaults to Pending, source to website).

ALTER TABLE public.job_applications
  ADD COLUMN IF NOT EXISTS current_title text,
  ADD COLUMN IF NOT EXISTS department text,
  ADD COLUMN IF NOT EXISTS company text,
  ADD COLUMN IF NOT EXISTS current_salary numeric(12,2),
  ADD COLUMN IF NOT EXISTS expected_salary numeric(12,2),
  ADD COLUMN IF NOT EXISTS hr_status text NOT NULL DEFAULT 'Pending',
  ADD COLUMN IF NOT EXISTS feedback text,
  ADD COLUMN IF NOT EXISTS sheet_date date,
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'website',
  ADD COLUMN IF NOT EXISTS created_by integer REFERENCES public.staff_users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz;

UPDATE public.job_applications SET sheet_date = created_at::date WHERE sheet_date IS NULL;
ALTER TABLE public.job_applications ALTER COLUMN sheet_date SET DEFAULT CURRENT_DATE;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'job_applications_hr_status_check') THEN
    ALTER TABLE public.job_applications
      ADD CONSTRAINT job_applications_hr_status_check CHECK (hr_status IN ('Pending', 'Accepted', 'Rejected'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'job_applications_source_check') THEN
    ALTER TABLE public.job_applications
      ADD CONSTRAINT job_applications_source_check CHECK (source IN ('website', 'headhunted'));
  END IF;
END $$;

-- Deleting or closing a job post must not wipe its candidates from the sheet.
ALTER TABLE public.job_applications DROP CONSTRAINT IF EXISTS job_applications_job_id_fkey;
ALTER TABLE public.job_applications
  ADD CONSTRAINT job_applications_job_id_fkey FOREIGN KEY (job_id) REFERENCES public.jobs(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS job_applications_sheet_date_idx ON public.job_applications (sheet_date DESC);

-- Headhunted candidates may have no email yet (the careers form still requires one).
ALTER TABLE public.job_applications ALTER COLUMN email DROP NOT NULL;
