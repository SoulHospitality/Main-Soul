-- Department scorecards: the weekly "Checklist_<Department>.xlsx" workbooks.
-- One scorecard per department, its items (target, direction, weeks, weight, frequency),
-- the staff HR allows to enter numbers, and one number per item per week.
-- New tables only; nothing existing changes. RLS on with no policies (API-only access).

CREATE TABLE IF NOT EXISTS public.kpi_scorecards (
  id          serial PRIMARY KEY,
  title       text NOT NULL UNIQUE,
  owner_note  text,
  starts_on   date NOT NULL,
  weeks       integer NOT NULL CHECK (weeks BETWEEN 1 AND 60),
  created_by  integer REFERENCES public.staff_users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (EXTRACT(DOW FROM starts_on) = 0)
);

CREATE TABLE IF NOT EXISTS public.kpi_scorecard_members (
  scorecard_id  integer NOT NULL REFERENCES public.kpi_scorecards(id) ON DELETE CASCADE,
  staff_user_id integer NOT NULL REFERENCES public.staff_users(id) ON DELETE CASCADE,
  added_by      integer REFERENCES public.staff_users(id) ON DELETE SET NULL,
  added_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (scorecard_id, staff_user_id)
);

CREATE TABLE IF NOT EXISTS public.kpi_scorecard_items (
  id            serial PRIMARY KEY,
  scorecard_id  integer NOT NULL REFERENCES public.kpi_scorecards(id) ON DELETE CASCADE,
  item_no       integer NOT NULL,
  section       text NOT NULL,
  label         text NOT NULL,
  definition    text,
  data_source   text,
  direction     text NOT NULL CHECK (direction IN ('>=', '<=')),
  target        numeric,
  from_week     integer NOT NULL CHECK (from_week >= 1),
  to_week       integer NOT NULL,
  weight        integer NOT NULL CHECK (weight BETWEEN 1 AND 5),
  basis         text CHECK (basis IN ('A', 'V', 'C', 'U')),
  basis_note    text,
  frequency     text NOT NULL CHECK (frequency IN ('weekly', 'monthly', 'quarterly')),
  auto_source   text,
  archived      boolean NOT NULL DEFAULT false,
  UNIQUE (scorecard_id, item_no),
  CHECK (to_week >= from_week)
);

CREATE TABLE IF NOT EXISTS public.kpi_scorecard_entries (
  item_id     integer NOT NULL REFERENCES public.kpi_scorecard_items(id) ON DELETE CASCADE,
  week        integer NOT NULL CHECK (week >= 1),
  value       numeric NOT NULL,
  -- 'auto' = the number Soul OS calculated was kept; 'manual' = typed or changed by a person.
  source      text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'auto')),
  auto_value  numeric,
  note        text,
  entered_by  integer REFERENCES public.staff_users(id) ON DELETE SET NULL,
  entered_at  timestamptz NOT NULL DEFAULT now(),
  -- HR's weekly sample check against the source (contract, books, Soul OS).
  checked_by  integer REFERENCES public.staff_users(id) ON DELETE SET NULL,
  checked_at  timestamptz,
  check_ok    boolean,
  check_note  text,
  PRIMARY KEY (item_id, week)
);

CREATE INDEX IF NOT EXISTS kpi_scorecard_items_card_idx ON public.kpi_scorecard_items (scorecard_id);
CREATE INDEX IF NOT EXISTS kpi_scorecard_members_staff_idx ON public.kpi_scorecard_members (staff_user_id);
CREATE INDEX IF NOT EXISTS kpi_scorecard_entries_week_idx ON public.kpi_scorecard_entries (week);

ALTER TABLE public.kpi_scorecards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kpi_scorecard_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kpi_scorecard_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kpi_scorecard_entries ENABLE ROW LEVEL SECURITY;
