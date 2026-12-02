-- 181: emergency paid holidays (heavy rain, storms, road closures, national emergencies). HR and the HR
-- manager add them for a date range and for everyone, some roles or some people. Those days are paid days
-- off: no lateness/no-show deductions, no leave balance used, and hours-per-week staff owe that day's share
-- less (Server/src/lib/emergencyHolidays.js). Additive only.
CREATE TABLE IF NOT EXISTS public.staff_emergency_holidays (
  id serial PRIMARY KEY,
  start_date date NOT NULL,
  end_date date NOT NULL,
  reason text NOT NULL,
  applies_to text NOT NULL DEFAULT 'all',
  roles text[] NOT NULL DEFAULT '{}',
  staff_ids integer[] NOT NULL DEFAULT '{}',
  created_by integer REFERENCES public.staff_users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT staff_emergency_holidays_dates_check CHECK (end_date >= start_date),
  CONSTRAINT staff_emergency_holidays_applies_to_check CHECK (applies_to = ANY (ARRAY['all'::text, 'roles'::text, 'staff'::text])),
  CONSTRAINT staff_emergency_holidays_reason_check CHECK (length(btrim(reason)) BETWEEN 3 AND 300)
);
CREATE INDEX IF NOT EXISTS staff_emergency_holidays_dates_idx ON public.staff_emergency_holidays (start_date, end_date);
-- The API is the only client (RLS on, no policies), like every other table.
ALTER TABLE public.staff_emergency_holidays ENABLE ROW LEVEL SECURITY;
