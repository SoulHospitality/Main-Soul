-- KPI phase 3 (2026-12-16): personal KPIs can use measures shared with the department checklists
-- (lib/kpiMeasures.js): owner leads added and unit inspections approved. Widens the allowed list only.

ALTER TABLE public.kpi_targets DROP CONSTRAINT IF EXISTS kpi_targets_metric_check;
ALTER TABLE public.kpi_targets
  ADD CONSTRAINT kpi_targets_metric_check
  CHECK (metric = ANY (ARRAY['reservations'::text, 'unit_acquisitions'::text, 'reviews'::text, 'check_ins'::text,
                             'owner_leads'::text, 'units_inspected'::text]));
