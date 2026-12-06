/**
 * Dashboard period presets for the CEO's date filter (web and app; the app imports this as @pms/dashboardPeriods).
 * Dates are YYYY-MM-DD in Cairo time. The server decides what the dates mean and ignores them for anyone but the CEO.
 */

export const DASHBOARD_PRESETS = [
  { key: 'this_month', label: 'This month' },
  { key: 'last_month', label: 'Last month' },
  { key: 'last_30', label: 'Last 30 days' },
  { key: 'this_year', label: 'This year' },
  { key: 'custom', label: 'Custom' },
];

/** Today in Cairo as YYYY-MM-DD. */
export function cairoToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

function shiftDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * { from, to } for a preset, or null for "this month" (the server's default, so no dates are sent).
 * @param {string} key
 * @param {string} today YYYY-MM-DD
 */
export function presetRange(key, today) {
  const y = Number(today.slice(0, 4));
  if (key === 'last_month') {
    const firstThis = `${today.slice(0, 7)}-01`;
    const lastPrev = shiftDays(firstThis, -1);
    return { from: `${lastPrev.slice(0, 7)}-01`, to: lastPrev };
  }
  if (key === 'last_30') return { from: shiftDays(today, -29), to: today };
  if (key === 'this_year') return { from: `${y}-01-01`, to: today };
  return null;
}

/** Short label for a period, e.g. "1 Nov – 30 Nov 2026". */
export function periodLabel(from, to) {
  if (!from || !to) return '';
  const fmt = (iso, withYear) =>
    new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', {
      timeZone: 'UTC',
      day: 'numeric',
      month: 'short',
      ...(withYear ? { year: 'numeric' } : {}),
    });
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  return `${fmt(from, !sameYear)} – ${fmt(to, true)}`;
}
