-- Three more chat classifications: influencer, collaboration and HR.
-- Widens the check only; no existing row changes. Keep in step with src/lib/inbox/types.js.
DO $$
DECLARE r record;
BEGIN
  -- Drop the old type check whatever it is called (it was declared inline in 127_inbox.sql).
  FOR r IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.inbox_conversations'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%sales_lead%'
  LOOP
    EXECUTE format('ALTER TABLE public.inbox_conversations DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE public.inbox_conversations ADD CONSTRAINT inbox_conversations_type_check
  CHECK (type IN ('unknown','sales_lead','existing_guest','owner','broker','complaint','supplier',
                  'influencer','collaboration','hr','spam','other'));
