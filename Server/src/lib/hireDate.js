// Hiring date on a staff account: a plain calendar date (YYYY-MM-DD), no time zone.

function bad(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

/**
 * Returns 'YYYY-MM-DD' or null (empty). Throws a 400 error for anything else.
 * A start date up to a year ahead is allowed (someone hired who starts later).
 */
function parseHireDate(value, { required = false, today = new Date() } = {}) {
  const s = value == null ? '' : String(value).trim();
  if (!s) {
    if (required) throw bad('Hiring date is required');
    return null;
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) throw bad('Enter a valid hiring date');
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d || y < 1990) {
    throw bad('Enter a valid hiring date');
  }
  const limit = new Date(Date.UTC(today.getUTCFullYear() + 1, today.getUTCMonth(), today.getUTCDate()));
  if (dt > limit) throw bad('The hiring date is more than a year ahead');
  return s;
}

module.exports = { parseHireDate };
