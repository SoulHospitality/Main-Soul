-- Cleanup (approved 2026-12-13): drop tables that no code reads or writes and that are empty in production.
--   backup_guest_housekeeping_20261204, backup_open_requests_20261204  one-off backups from migration 185
--   staff_mail_accounts                                                left from the removed Mail feature
--   fixed_assets, fixed_asset_depreciation                             never wired to any screen
--   staff_reservation_targets                                          replaced by the KPI targets
-- A table that holds any row is kept (with a notice) rather than dropped. ledger_events stays: it is part of the
-- finance ledger core (migration 176) even while empty. Column definitions are backed up in Main-Soul-preserved.

DO $$
DECLARE
  t text;
  n bigint;
BEGIN
  FOREACH t IN ARRAY ARRAY['fixed_asset_depreciation', 'fixed_assets', 'staff_mail_accounts',
                           'staff_reservation_targets', 'backup_open_requests_20261204',
                           'backup_guest_housekeeping_20261204'] LOOP
    IF to_regclass('public.' || t) IS NULL THEN
      CONTINUE;
    END IF;
    EXECUTE format('SELECT count(*) FROM public.%I', t) INTO n;
    IF n > 0 THEN
      RAISE NOTICE 'kept %: it holds % rows', t, n;
    ELSE
      EXECUTE format('DROP TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;
