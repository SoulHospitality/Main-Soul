export const PAYROLL_CYCLE_START_DAY = 26;
export const DAYS_IN_MONTH = 30;
/** Hourly rate = daily rate ÷ 8 (same as the server). */
export const HOURS_IN_DAY = 8;
export const PAID_EXCUSE_MAX_PER_MONTH = 2;
export const PAID_EXCUSE_MAX_HOURS = null;
/** @deprecated */
export const EARLY_LEAVE_MAX_PER_YEAR = PAID_EXCUSE_MAX_PER_MONTH;

function pad2(n) {
  return String(n).padStart(2, '0');
}

function isoFromLocal(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** Cycle labeled `month` runs from the 26th of the previous month through the 25th. */
export function payrollCycleBounds(year, month) {
  const y = Number(year);
  const m = Number(month);
  const from = new Date(y, m - 2, PAYROLL_CYCLE_START_DAY);
  const through = new Date(y, m - 1, PAYROLL_CYCLE_START_DAY - 1);
  return {
    year: y,
    month: m,
    from: isoFromLocal(from),
    through: isoFromLocal(through),
    to: isoFromLocal(new Date(y, m - 1, PAYROLL_CYCLE_START_DAY)),
  };
}

/** The 26th opens the next month's cycle. */
export function payrollCycleForDate(isoDate) {
  const [y, m, d] = String(isoDate || '').slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return payrollCycleBounds(1970, 1);
  if (d >= PAYROLL_CYCLE_START_DAY) {
    const next = new Date(y, m, 1);
    return payrollCycleBounds(next.getFullYear(), next.getMonth() + 1);
  }
  return payrollCycleBounds(y, m);
}

export function currentPayrollPeriod(now = new Date()) {
  const cycle = payrollCycleForDate(isoFromLocal(now));
  return { year: cycle.year, month: cycle.month };
}

export function formatCycleRange(from, through) {
  const fmt = (iso) => {
    const [y, m, d] = String(iso || '').slice(0, 10).split('-').map(Number);
    if (!y || !m || !d) return '';
    return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  };
  return `${fmt(from)} – ${fmt(through)}`;
}

export function dailyRate(baseSalary) {
  return Math.round(((Number(baseSalary) || 0) / DAYS_IN_MONTH + Number.EPSILON) * 100) / 100;
}

export function hourlyRate(baseSalary) {
  return Math.round((dailyRate(baseSalary) / HOURS_IN_DAY + Number.EPSILON) * 100) / 100;
}

/** Minutes from check-in to check-out (HH:MM); a check-out earlier than the check-in is after midnight. Same rule as the server. */
export function boxMinutes(checkIn, checkOut) {
  const parse = (v) => {
    const m = String(v || '').trim().match(/^(\d{1,2}):(\d{2})/);
    if (!m) return null;
    const hh = Number(m[1]);
    const mm = Number(m[2]);
    return hh > 23 || mm > 59 ? null : hh * 60 + mm;
  };
  const a = parse(checkIn);
  const b = parse(checkOut);
  if (a == null || b == null || a === b) return 0;
  return b > a ? b - a : b + 24 * 60 - a;
}

/** 465 → "7h 45m", 480 → "8h", 0 → "0h". */
export function formatMinutes(minutes) {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m ? `${h}h ${String(m).padStart(2, '0')}m` : `${h}h`;
}

/** 465 → "7:45" (fits inside an attendance box). */
export function shortMinutes(minutes) {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export const LEAVE_TYPE_LABELS = {
  casual: 'Casual',
  annual: 'Annual',
  early_leave: 'Excuse',
  paid_excuse: 'Excuse',
  excuse: 'Excuse',
  unpaid_excuse: 'Excuse (unpaid, old type)',
  sick: 'Sick leave',
  holiday: 'Holiday',
  day_off: 'Day off',
  unpaid: 'Unpaid',
  mission: 'Mission',
  meeting: 'Meeting',
  emergency: 'Emergency holiday (paid)',
};

export function formatUnpaidLeaveAvailable(leaveSnap) {
  if (leaveSnap?.unpaid_unlimited) return 'Unlimited';
  const n = Number(leaveSnap?.unpaid_available);
  return Number.isFinite(n) ? n : 'Unlimited';
}

export function isExcuseLeaveType(leaveType) {
  const t = String(leaveType || '');
  return t === 'paid_excuse' || t === 'unpaid_excuse' || t === 'early_leave' || t === 'excuse';
}

export function isMissionLeaveType(leaveType) {
  return String(leaveType || '') === 'mission';
}

/** Day + time window requests (excuses and missions). */
export function isTimedLeaveType(leaveType) {
  return isExcuseLeaveType(leaveType) || isMissionLeaveType(leaveType);
}

export function requestableLeaveTypes(canRequestHolidays) {
  const unpaid = { value: 'unpaid', label: 'Unpaid leave (manager then HR)' };
  // One excuse type: 2 per payroll month (26th–25th), any length.
  const excuse = { value: 'paid_excuse', label: 'Excuse (2 per month, any time · manager then HR)' };
  const mission = { value: 'mission', label: 'Mission (paid time · manager then HR)' };
  if (canRequestHolidays) {
    return [
      { value: 'casual', label: 'Casual (manager then HR)' },
      { value: 'annual', label: 'Annual (manager then HR)' },
      excuse,
      mission,
      unpaid,
    ];
  }
  return [excuse, mission, unpaid];
}

export function computeAttendanceAmount(baseSalary, { status, check_in } = {}) {
  const rate = dailyRate(baseSalary);
  const st = String(status || '').toLowerCase();
  if (st === 'on_time') return 0;
  if (st === 'no_show') return Math.round((rate * 2 + Number.EPSILON) * 100) / 100;
  if (st !== 'late') return 0;
  const text = String(check_in || '').trim();
  const m = text.match(/^(\d{1,2}):(\d{2})/);
  if (!m) return 0;
  const minutes = Number(m[1]) * 60 + Number(m[2]);
  let factor = 1;
  if (minutes <= 11 * 60 + 15) factor = 0;
  else if (minutes <= 11 * 60 + 30) factor = 0.25;
  else if (minutes <= 12 * 60) factor = 0.5;
  return Math.round((rate * factor + Number.EPSILON) * 100) / 100;
}

export const DEDUCTION_TYPE_LABELS = {
  lateness: 'Lateness',
  delay: 'Lateness',
  absence: 'Absence',
  performance: 'Performance',
  advance: 'Advance',
  other: 'Other',
  penalty: 'Penalty',
  bonus: 'Bonus',
  loan: 'Loan',
  wfh: 'Work from home',
  early_leave: 'Left early',
  weekly_hours: 'Hours short (week)',
};
