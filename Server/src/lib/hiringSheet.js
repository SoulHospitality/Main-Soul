/**
 * Hiring sheet rules: which fields HR may set on a candidate row, how they're checked, and the summary
 * figures shown above the sheet. Pure functions, no database.
 */
const HR_STATUSES = ['Pending', 'Accepted', 'Rejected'];
const SOURCES = ['website', 'headhunted'];
const TEXT_FIELDS = { full_name: 120, email: 160, phone: 30, current_title: 120, department: 120, company: 120, feedback: 2000, hr_name: 80, source_channel: 60 };

const round1 = (n) => Math.round(n * 10) / 10;
const pct = (part, whole) => (whole ? round1((part / whole) * 100) : 0);

function money(value, label) {
  if (value === null || value === undefined || value === '') return { value: null };
  const n = typeof value === 'number' ? value : Number(String(value).replace(/[,\s]/g, '').replace(/egp/i, ''));
  if (!Number.isFinite(n) || n < 0 || n > 100000000) return { error: `${label} must be a number of EGP` };
  return { value: Math.round(n * 100) / 100 };
}

/**
 * Checks the fields a sheet row may set. Unknown fields are ignored; with create, a name is required.
 * @returns {{ values: object, error: string | null }}
 */
function cleanSheetInput(body = {}, { create = false } = {}) {
  const values = {};
  for (const [field, max] of Object.entries(TEXT_FIELDS)) {
    if (!(field in body)) continue;
    const v = String(body[field] ?? '').trim().slice(0, max);
    values[field] = v || null;
  }
  if ((create || 'full_name' in body) && !values.full_name) return { values, error: 'Candidate name is required' };
  if (values.phone) {
    const digits = values.phone.replace(/\D/g, '');
    if (!/^\+?[\d\s()-]+$/.test(values.phone) || digits.length < 7 || digits.length > 15) return { values, error: 'Enter a valid phone number' };
  }
  if (values.email && !/^\S+@\S+\.\S+$/.test(values.email)) return { values, error: 'Enter a valid email address' };
  for (const [field, label] of [['current_salary', 'Current salary'], ['expected_salary', 'Expected salary']]) {
    if (!(field in body)) continue;
    const m = money(body[field], label);
    if (m.error) return { values, error: m.error };
    values[field] = m.value;
  }
  if ('hr_status' in body) {
    const s = HR_STATUSES.find((x) => x.toLowerCase() === String(body.hr_status || '').trim().toLowerCase());
    if (!s) return { values, error: `HR status must be ${HR_STATUSES.join(', ')}` };
    values.hr_status = s;
  }
  if ('source' in body) {
    const s = String(body.source || '').trim().toLowerCase();
    if (!SOURCES.includes(s)) return { values, error: 'Source must be website or headhunted' };
    values.source = s;
  }
  if ('sheet_date' in body) {
    const d = String(body.sheet_date || '').trim();
    if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) return { values, error: 'Date must be YYYY-MM-DD' };
    values.sheet_date = d || null;
  }
  return { values, error: null };
}

const avg = (nums) => (nums.length ? Math.round(nums.reduce((a, b) => a + b, 0) / nums.length) : null);
const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

/** Summary figures for the top of the sheet. */
function hiringSummary(rows = []) {
  const total = rows.length;
  const status = { Accepted: 0, Rejected: 0, Pending: 0 };
  const sources = { website: { count: 0, accepted: 0 }, headhunted: { count: 0, accepted: 0 } };
  const depts = new Map();
  const months = new Map();
  const current = [];
  const expected = [];
  const raises = [];
  for (const r of rows) {
    const st = HR_STATUSES.includes(r.hr_status) ? r.hr_status : 'Pending';
    const accepted = st === 'Accepted' ? 1 : 0;
    status[st] += 1;
    const src = r.source === 'headhunted' ? 'headhunted' : 'website';
    sources[src].count += 1;
    sources[src].accepted += accepted;
    const dept = String(r.department || '').trim() || 'Not set';
    const d = depts.get(dept) || { department: dept, count: 0, accepted: 0 };
    d.count += 1;
    d.accepted += accepted;
    depts.set(dept, d);
    const month = String(r.sheet_date || r.created_at || '').slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(month)) {
      const m = months.get(month) || { month, count: 0, accepted: 0 };
      m.count += 1;
      m.accepted += accepted;
      months.set(month, m);
    }
    const c = num(r.current_salary);
    const e = num(r.expected_salary);
    if (c != null && Number.isFinite(c)) current.push(c);
    if (e != null && Number.isFinite(e)) expected.push(e);
    if (c > 0 && e != null && Number.isFinite(e)) raises.push(((e - c) / c) * 100);
  }
  const decided = status.Accepted + status.Rejected;
  const sourceOut = (s) => ({ count: s.count, pct: pct(s.count, total), accepted: s.accepted, acceptancePct: s.count ? pct(s.accepted, s.count) : 0 });
  return {
    total,
    status,
    acceptedPct: pct(status.Accepted, total),
    rejectedPct: pct(status.Rejected, total),
    pendingPct: pct(status.Pending, total),
    decidedAcceptancePct: decided ? pct(status.Accepted, decided) : null,
    sources: { website: sourceOut(sources.website), headhunted: sourceOut(sources.headhunted) },
    avgCurrentSalary: avg(current),
    avgExpectedSalary: avg(expected),
    avgRaisePct: raises.length ? round1(raises.reduce((a, b) => a + b, 0) / raises.length) : null,
    departments: [...depts.values()]
      .map((d) => ({ ...d, pct: pct(d.count, total) }))
      .sort((a, b) => b.count - a.count || a.department.localeCompare(b.department)),
    months: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)),
  };
}

module.exports = { HR_STATUSES, SOURCES, cleanSheetInput, hiringSummary };
