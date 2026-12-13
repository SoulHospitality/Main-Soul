-- Hiring schedule: HR's month-by-month interview sheet (calling date, interview, feedback, salary, hiring date).
-- New table only; nothing existing changes.

CREATE TABLE IF NOT EXISTS public.hiring_schedule (
  id               serial PRIMARY KEY,
  calling_date     date,
  interview_date   date,
  interview_time   time,
  second_interview text,
  hr_name          text,
  full_name        text NOT NULL,
  title            text,
  phone            text,
  source           text,
  feedback         text,
  comment          text,
  salary           numeric(12,2),
  hiring_date      date,
  created_by       integer REFERENCES public.staff_users(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz
);

CREATE INDEX IF NOT EXISTS hiring_schedule_dates_idx ON public.hiring_schedule (interview_date, calling_date);

ALTER TABLE public.hiring_schedule ENABLE ROW LEVEL SECURITY;
