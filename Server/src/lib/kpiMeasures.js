/**
 * Measures that record who did the work, shared by personal KPIs and department checklists.
 *
 * One definition per measure: a personal KPI counts it for its people, and a checklist item that
 * uses the same measure shows who its number is made of. The department number is the sum over
 * everyone, so personal KPIs add up into the department's item.
 */
const { inArea, CAIRO } = require('./kpiScorecardAutoExtra');

const PERSON_MEASURES = {
  owner_leads: {
    label: 'Owner leads added',
    // Leads an acquisition agent adds to Soul OS.
    sql: () => `SELECT l.created_by AS staff_id, ${CAIRO('l.created_at')}::text AS day, COUNT(*)::int AS amount
      FROM acquisition_leads l
      WHERE l.created_by IS NOT NULL AND ${CAIRO('l.created_at')} BETWEEN $1::date AND $2::date
      GROUP BY 1, 2`,
  },
  units_signed: {
    label: 'Units signed',
    // Same rule as the personal "Unit acquisitions" KPI and the checklist: rental units a staff member added.
    sql: (area) => `SELECT u.created_by_staff AS staff_id, ${CAIRO('u.created_at')}::text AS day, COUNT(*)::int AS amount
      FROM units u
      WHERE u.created_by_staff IS NOT NULL AND COALESCE(u.listing_type, 'rent') = 'rent'
        AND ${CAIRO('u.created_at')} BETWEEN $1::date AND $2::date ${area ? `AND ${inArea(area)}` : ''}
      GROUP BY 1, 2`,
  },
  units_inspected: {
    label: 'Unit inspections approved',
    // The inspector assigned to a unit whose inspection checklist was approved.
    sql: (area) => `SELECT i.assigned_to AS staff_id, ${CAIRO('i.checklist_approved_at')}::text AS day, COUNT(DISTINCT i.unit_id)::int AS amount
      FROM unit_inspections i JOIN units u ON u.id = i.unit_id
      WHERE i.assigned_to IS NOT NULL AND i.checklist_approved_at IS NOT NULL
        AND ${CAIRO('i.checklist_approved_at')} BETWEEN $1::date AND $2::date ${area ? `AND ${inArea(area)}` : ''}
      GROUP BY 1, 2`,
  },
};

const AREAS = new Set(['galala', 'new_cairo', 'gouna', 'north_coast', 'sokhna_gouna']);

/** The per-person measure behind a checklist item's Soul OS number, or null. */
function personMeasureFor(autoSource) {
  const src = String(autoSource || '');
  if (src === 'owner_leads') return { key: 'owner_leads', area: null, sinceStart: false };
  let m = /^units_signed_([a-z_]+?)(_total)?$/.exec(src);
  if (m && AREAS.has(m[1])) return { key: 'units_signed', area: m[1], sinceStart: Boolean(m[2]) };
  m = /^units_approved_([a-z_]+)$/.exec(src);
  if (m && AREAS.has(m[1])) return { key: 'units_inspected', area: m[1], sinceStart: false };
  return null;
}

/**
 * Rows { staff_id, day, amount } for a measure between two dates (inclusive, Cairo days).
 * staffIds limits it to some people (personal KPIs); without it everyone counts (checklists).
 */
async function measureByPerson(query, key, { from, to, area = null, staffIds = null }) {
  const def = PERSON_MEASURES[key];
  if (!def) throw new Error(`Unknown measure ${key}`);
  if (area && !AREAS.has(area)) throw new Error(`Unknown area ${area}`);
  const sql = def.sql(area);
  const { rows } = staffIds
    ? await query(`SELECT * FROM (${sql}) m WHERE m.staff_id = ANY($3::int[])`, [from, to, staffIds])
    : await query(sql, [from, to]);
  return rows.map((r) => ({ staff_id: Number(r.staff_id), day: r.day, amount: Number(r.amount) || 0 }));
}

/** Totals per person, largest first. */
function totalsByPerson(rows) {
  const totals = new Map();
  for (const r of rows) totals.set(r.staff_id, (totals.get(r.staff_id) || 0) + r.amount);
  return [...totals].map(([staff_id, amount]) => ({ staff_id, amount })).sort((a, b) => b.amount - a.amount || a.staff_id - b.staff_id);
}

module.exports = { PERSON_MEASURES, personMeasureFor, measureByPerson, totalsByPerson };
