-- Amenity spelling fix (2026-12-14, website benchmark report): the PMS picklist had "Bed Lines"
-- and "Hot Watter Kettls", and some homes list "Air Conditioning" next to "Air conditioning".
-- Back up the affected homes' amenities first, then rename in place, keeping the original order
-- and dropping any duplicate the rename creates.

CREATE TABLE IF NOT EXISTS public.backup_20261214_amenity_spelling AS
  SELECT id, amenities, now() AS taken_at
  FROM public.units
  WHERE amenities && ARRAY['Bed Lines', 'Hot Watter Kettls', 'Air Conditioning']::text[];

ALTER TABLE public.backup_20261214_amenity_spelling ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.backup_20261214_amenity_spelling IS 'Backup (2026-12-14) of units.amenities for homes with misspelt amenities, before migration 197 renamed them.';

UPDATE public.units u
SET amenities = (
  SELECT coalesce(array_agg(s.fixed ORDER BY s.first_pos), '{}')
  FROM (
    SELECT f.fixed, min(t.ord) AS first_pos
    FROM unnest(u.amenities) WITH ORDINALITY AS t(v, ord)
    CROSS JOIN LATERAL (
      SELECT CASE t.v
        WHEN 'Bed Lines' THEN 'Bed linens'
        WHEN 'Hot Watter Kettls' THEN 'Hot water kettle'
        WHEN 'Air Conditioning' THEN 'Air conditioning'
        ELSE t.v END AS fixed
    ) f
    GROUP BY f.fixed
  ) s
)
WHERE u.amenities && ARRAY['Bed Lines', 'Hot Watter Kettls', 'Air Conditioning']::text[];
