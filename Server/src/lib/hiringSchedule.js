/**
 * Hiring schedule rules: the interview sheet HR keeps month by month (calling date, interview, feedback,
 * salary, hiring date). Pure functions, no database.
 */
const FEEDBACK = ['accepted', 'rejected', 'no show', 'not interested', 'no answer', 'move meeting', 'cancel meeting', 'waiting list', 'good'];
const TEXT_FIELDS = { full_name: 120, title: 80, phone: 40, source: 60, hr_name: 80, second_interview: 60, comment: 1000 };
const DATE_FIELDS = { calling_date: 'Calling date', interview_date: 'Interview date', hiring_date: 'Hiring date' };

function validDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

/**
 * Checks the fields a schedule row may set. Unknown fields are ignored; with create, a name is required.
 * @returns {{ values: object, error: string | null }}
 */
function cleanScheduleInput(body = {}, { create = false } = {}) {
  const values = {};
  for (const [field, max] of Object.entries(TEXT_FIELDS)) {
    if (!(field in body)) continue;
    const v = String(body[field] ?? '').trim().slice(0, max);
    values[field] = v || null;
  }
  if ((create || 'full_name' in body) && !values.full_name) return { values, error: 'Name is required' };
  if (values.phone) {
    // One or two numbers, as HR types them in the sheet (e.g. "01115466706-01011240109").
    const digits = values.phone.replace(/\D/g, '');
    if (!/^\+?[\d\s()/,-]+$/.test(values.phone) || digits.length < 7 || digits.length > 30) return { values, error: 'Enter a valid phone number' };
  }
  for (const [field, label] of Object.entries(DATE_FIELDS)) {
    if (!(field in body)) continue;
    const d = String(body[field] ?? '').trim();
    if (d && !validDate(d)) return { values, error: `${label} must be a valid date` };
    values[field] = d || null;
  }
  if ('interview_time' in body) {
    const t = String(body.interview_time ?? '').trim();
    if (t && !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(t)) return { values, error: 'Enter a valid interview time' };
    values.interview_time = t ? t.slice(0, 5) : null;
  }
  if ('feedback' in body) {
    const raw = String(body.feedback ?? '').trim().toLowerCase();
    if (raw && !FEEDBACK.includes(raw)) return { values, error: `Feedback must be one of: ${FEEDBACK.join(', ')}` };
    values.feedback = raw || null;
  }
  if ('salary' in body) {
    const raw = body.salary;
    if (raw === null || raw === undefined || raw === '') values.salary = null;
    else {
      const n = typeof raw === 'number' ? raw : Number(String(raw).replace(/[,\s]/g, '').replace(/egp/i, ''));
      if (!Number.isFinite(n) || n < 0 || n > 100000000) return { values, error: 'Salary must be a number of EGP' };
      values.salary = Math.round(n * 100) / 100;
    }
  }
  return { values, error: null };
}

/** The month tab a row belongs to ('YYYY-MM'): its interview date, else its calling date, else when it was added. */
function scheduleMonth(row) {
  const pick = row.interview_date || row.calling_date;
  if (pick) return String(pick).slice(0, 7);
  const c = row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at || '');
  return c.slice(0, 7);
}

module.exports = { FEEDBACK, cleanScheduleInput, scheduleMonth };
