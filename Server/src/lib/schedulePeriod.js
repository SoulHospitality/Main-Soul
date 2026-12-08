/**
 * Staff schedule months follow the payroll cycle: the "December" schedule runs 26 Nov → 25 Dec.
 * Dates are plain YYYY-MM-DD strings (Cairo calendar days).
 */
const pad = (n) => String(n).padStart(2, '0');

function addMonths(month, delta) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}

/** @param {string} month YYYY-MM → { from: 26th of the month before, to: 25th of this month } */
function schedulePeriod(month) {
  return { from: `${addMonths(month, -1)}-26`, to: `${month}-25` };
}

/** The schedule month a day belongs to (the 26th onwards counts toward the next month). */
function scheduleMonthFor(date) {
  const month = date.slice(0, 7);
  return Number(date.slice(8, 10)) >= 26 ? addMonths(month, 1) : month;
}

module.exports = { schedulePeriod, scheduleMonthFor };
