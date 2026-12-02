/**
 * Emergency paid holidays: days HR closes work for a reason nobody planned (heavy rain, a storm, a road
 * closure, a national emergency). They are paid days off for the people they cover:
 * - no lateness, early-leave or no-show deduction on those days (attendance writes zero, and existing
 *   lateness/absence deductions for those days are removed when the holiday is added);
 * - no leave balance is used;
 * - people paid by hours per week owe that day's share less, exactly like a day of approved leave;
 * - HR payroll rules (no-show / lateness counts) skip those days.
 * Someone who still came in keeps their attendance record; it just costs nothing.
 *
 * Scope: everyone, some roles, or some people. Covered people are worked out when it is read, so a role
 * scope also covers people who change into that role later.
 */
const APPLIES_TO = ['all', 'roles', 'staff'];
const MAX_DAYS = 31;

function iso(v) {
  return String(v || '').slice(0, 10);
}

/** Does this holiday cover this person (on any of its days)? */
function coversStaff(holiday, staff) {
  if (!holiday || !staff) return false;
  if (holiday.applies_to === 'all') return true;
  if (holiday.applies_to === 'roles') return (holiday.roles || []).includes(String(staff.role || ''));
  if (holiday.applies_to === 'staff') return (holiday.staff_ids || []).map(Number).includes(Number(staff.id));
  return false;
}

function coversDate(holiday, date) {
  const d = iso(date);
  return d >= iso(holiday.start_date) && d <= iso(holiday.end_date);
}

/** The emergency holiday covering this person on this date, or null. */
function holidayFor(holidays, staff, date) {
  return (holidays || []).find((h) => coversDate(h, date) && coversStaff(h, staff)) || null;
}

/** Every date between from and to (inclusive) that an emergency holiday gives this person off. */
function emergencyDates(holidays, staff, from, to) {
  const out = new Set();
  for (const h of holidays || []) {
    if (!coversStaff(h, staff)) continue;
    let d = iso(h.start_date) > iso(from) ? iso(h.start_date) : iso(from);
    const end = iso(h.end_date) < iso(to) ? iso(h.end_date) : iso(to);
    while (d <= end) {
      out.add(d);
      const [y, m, day] = d.split('-').map(Number);
      d = new Date(Date.UTC(y, m - 1, day + 1)).toISOString().slice(0, 10);
    }
  }
  return out;
}

/** Validates what HR submitted. Returns the clean row or throws a 400 with a plain reason. */
function cleanEmergencyHoliday(body, { knownRoles = null } = {}) {
  const fail = (message) => Object.assign(new Error(message), { status: 400 });
  const start = iso(body?.start_date);
  const end = iso(body?.end_date || body?.start_date);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) throw fail('Choose the first and last day');
  if (end < start) throw fail('The last day is before the first day');
  const days = Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000) + 1;
  if (days > MAX_DAYS) throw fail(`An emergency holiday can cover at most ${MAX_DAYS} days`);
  const reason = String(body?.reason || '').trim();
  if (reason.length < 3) throw fail('Write the reason (for example: heavy rain, roads closed)');
  if (reason.length > 300) throw fail('Keep the reason under 300 characters');
  const appliesTo = String(body?.applies_to || 'all');
  if (!APPLIES_TO.includes(appliesTo)) throw fail('Choose who it applies to');
  let roles = [];
  let staffIds = [];
  if (appliesTo === 'roles') {
    roles = [...new Set((Array.isArray(body?.roles) ? body.roles : []).map((r) => String(r).trim()).filter(Boolean))];
    if (!roles.length) throw fail('Choose at least one role');
    if (knownRoles && roles.some((r) => !knownRoles.includes(r))) throw fail('Unknown role');
  }
  if (appliesTo === 'staff') {
    staffIds = [...new Set((Array.isArray(body?.staff_ids) ? body.staff_ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    if (!staffIds.length) throw fail('Choose at least one person');
  }
  return { start_date: start, end_date: end, reason, applies_to: appliesTo, roles, staff_ids: staffIds, days };
}

/** Emergency holidays overlapping a date range (inclusive). */
async function listEmergencyHolidays(query, from, to) {
  const { rows } = await query(
    `SELECT id, start_date::text AS start_date, end_date::text AS end_date, reason, applies_to,
            COALESCE(roles, '{}') AS roles, COALESCE(staff_ids, '{}') AS staff_ids
     FROM staff_emergency_holidays
     WHERE start_date <= $2::date AND end_date >= $1::date
     ORDER BY start_date`,
    [from, to]
  );
  return rows;
}

module.exports = {
  APPLIES_TO,
  MAX_DAYS,
  coversStaff,
  coversDate,
  holidayFor,
  emergencyDates,
  cleanEmergencyHoliday,
  listEmergencyHolidays,
};
