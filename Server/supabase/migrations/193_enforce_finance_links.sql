-- 193: Enforce finance links that existed only in meaning.
--
-- Adds foreign keys for: the ledger line dimensions (unit, reservation, owner, employee, vendor),
-- receivables and guest follow-up (-> reservations), and supplier bill -> expense.
--
-- Each key is added NOT VALID, which enforces it at once for new and changed rows without checking
-- existing rows. It is then validated only if no existing row breaks it; otherwise it stays NOT VALID
-- and a NOTICE reports how many rows point nowhere. No rows are changed by this migration.
--
-- On delete:
--   ledger_lines     NO ACTION  ledger rows are immutable, so the referenced record must be kept
--   ar_write_offs    NO ACTION  a write-off is finance history
--   ar_collection_actions, guest_outreach, guest_reviews  CASCADE  notes and logs about a stay go with it
--   vendor_invoices.expense_id  SET NULL  deleting an expense keeps the supplier bill (today's behaviour)
DO $$
DECLARE
  l record;
  orphans bigint;
BEGIN
  FOR l IN
    SELECT * FROM (VALUES
      ('ledger_lines',          'unit_id',        'units',        'id', 'NO ACTION', 'ledger_lines_unit_id_fkey'),
      ('ledger_lines',          'reservation_id', 'reservations', 'id', 'NO ACTION', 'ledger_lines_reservation_id_fkey'),
      ('ledger_lines',          'owner_id',       'staff_users',  'id', 'NO ACTION', 'ledger_lines_owner_id_fkey'),
      ('ledger_lines',          'employee_id',    'staff_users',  'id', 'NO ACTION', 'ledger_lines_employee_id_fkey'),
      ('ledger_lines',          'vendor_id',      'vendors',      'id', 'NO ACTION', 'ledger_lines_vendor_id_fkey'),
      ('ar_write_offs',         'reservation_id', 'reservations', 'id', 'NO ACTION', 'ar_write_offs_reservation_id_fkey'),
      ('ar_collection_actions', 'reservation_id', 'reservations', 'id', 'CASCADE',   'ar_collection_actions_reservation_id_fkey'),
      ('guest_outreach',        'reservation_id', 'reservations', 'id', 'CASCADE',   'guest_outreach_reservation_id_fkey'),
      ('guest_reviews',         'reservation_id', 'reservations', 'id', 'CASCADE',   'guest_reviews_reservation_id_fkey'),
      ('vendor_invoices',       'expense_id',     'expenses',     'id', 'SET NULL',  'vendor_invoices_expense_id_fkey')
    ) AS v(tbl, col, ref, refcol, ondel, name)
  LOOP
    IF to_regclass('public.' || l.tbl) IS NULL OR to_regclass('public.' || l.ref) IS NULL THEN
      RAISE NOTICE 'skipping %: table missing', l.name;
      CONTINUE;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint WHERE conname = l.name AND conrelid = ('public.' || l.tbl)::regclass
    ) THEN
      EXECUTE format(
        'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES public.%I (%I) ON DELETE %s NOT VALID',
        l.tbl, l.name, l.col, l.ref, l.refcol, l.ondel
      );
    END IF;
    EXECUTE format(
      'SELECT count(*) FROM public.%I c WHERE c.%I IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.%I r WHERE r.%I = c.%I)',
      l.tbl, l.col, l.ref, l.refcol, l.col
    ) INTO orphans;
    IF orphans = 0 THEN
      EXECUTE format('ALTER TABLE public.%I VALIDATE CONSTRAINT %I', l.tbl, l.name);
    ELSE
      RAISE NOTICE '% row(s) in %.% point to a missing % row; % left NOT VALID (new rows are still checked)',
        orphans, l.tbl, l.col, l.ref, l.name;
    END IF;
  END LOOP;
END $$;

-- Indexes so deletes on the referenced tables and dimension reports stay fast.
CREATE INDEX IF NOT EXISTS idx_ledger_lines_unit ON public.ledger_lines (unit_id) WHERE unit_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ledger_lines_reservation ON public.ledger_lines (reservation_id) WHERE reservation_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ledger_lines_owner ON public.ledger_lines (owner_id) WHERE owner_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ledger_lines_employee ON public.ledger_lines (employee_id) WHERE employee_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ledger_lines_vendor ON public.ledger_lines (vendor_id) WHERE vendor_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_vendor_invoices_expense ON public.vendor_invoices (expense_id) WHERE expense_id IS NOT NULL;
