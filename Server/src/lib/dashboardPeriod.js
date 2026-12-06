/**
 * The period the PMS dashboard's figures cover. Everyone gets this month to date; only the CEO (role admin) may
 * pick other dates. Dates from anyone else are ignored. Today's arrivals and departures always stay on today.
 */
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 366 * 3;

function validDate(s) {
  if (typeof s !== 'string' || !ISO.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function daysBetween(a, b) {
  return Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 86400000);
}

/**
 * @param {{ from?: string, to?: string, isCeo: boolean, today: string, clampFrom: (d: string) => string }} input
 * @returns {{ from: string, to: string, custom: boolean } | { error: string }}
 */
function dashboardPeriod({ from, to, isCeo, today, clampFrom }) {
  const defaults = { from: clampFrom(`${today.slice(0, 7)}-01`), to: today, custom: false };
  if (!isCeo || (from == null && to == null) || (from === '' && to === '')) return defaults;
  if (!validDate(from) || !validDate(to)) return { error: 'Choose a valid start and end date.' };
  if (from > to) return { error: 'The start date must be before the end date.' };
  if (daysBetween(from, to) > MAX_DAYS) return { error: 'Choose a period of three years or less.' };
  const start = clampFrom(from);
  if (start > to) return { error: 'There are no figures before the books started.' };
  return { from: start, to, custom: true };
}

module.exports = { dashboardPeriod, validDate };
