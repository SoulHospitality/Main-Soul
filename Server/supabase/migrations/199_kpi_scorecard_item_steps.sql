-- Department scorecards, phase 2 (2026-12-16): one item can have a target that steps up over the weeks,
-- instead of a second row that repeats the item only to change its target.
-- steps = [{ "from_week": 1, "to_week": 8, "target": 150000, "weight": 2 }, ...], sorted, weeks not overlapping.
-- NULL = one target and weight for all the item's weeks (from_week–to_week), as before.
-- Adds a column only; no rows change here. Repeated rows are merged by HR from the PMS (or on import).

ALTER TABLE public.kpi_scorecard_items ADD COLUMN IF NOT EXISTS steps jsonb;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'kpi_scorecard_items_steps_array') THEN
    ALTER TABLE public.kpi_scorecard_items
      ADD CONSTRAINT kpi_scorecard_items_steps_array CHECK (steps IS NULL OR jsonb_typeof(steps) = 'array');
  END IF;
END $$;

COMMENT ON COLUMN public.kpi_scorecard_items.steps IS 'Targets by week: [{from_week, to_week, target, weight}], sorted and not overlapping; NULL = one target for all weeks.';
