-- Scorecards in English and repeated rows merged (requested 2026-12-16).
-- Back up every scorecard row and weekly number before the one-time job
-- (src/jobs/scorecardEnglish.js) merges the repeated rows and translates the Arabic text.

CREATE TABLE IF NOT EXISTS public.backup_20261216_scorecard_items AS
  SELECT i.*, now() AS taken_at FROM public.kpi_scorecard_items i;

ALTER TABLE public.backup_20261216_scorecard_items ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.backup_20261216_scorecard_items IS 'Backup (2026-12-16) of kpi_scorecard_items before the one-time job merged repeated rows and translated the items to English.';

CREATE TABLE IF NOT EXISTS public.backup_20261216_scorecard_entries AS
  SELECT e.*, now() AS taken_at FROM public.kpi_scorecard_entries e;

ALTER TABLE public.backup_20261216_scorecard_entries ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.backup_20261216_scorecard_entries IS 'Backup (2026-12-16) of kpi_scorecard_entries before the one-time job merged repeated scorecard rows.';
