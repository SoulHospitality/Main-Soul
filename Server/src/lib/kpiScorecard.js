/**
 * Department scorecards (the weekly "Checklist_<Department>.xlsx" workbooks).
 *
 * Pure rules, no database. They reproduce the workbook formulas:
 *  - an item is due in a week when the week is inside its From–To weeks and its
 *    frequency matches (weekly every week, monthly in month-end weeks, quarterly
 *    in quarter-end weeks);
 *  - a due item with a number and a target passes when the number meets the
 *    target in its direction (≥ or ≤, target included);
 *  - section and department scores are passed weight ÷ counted weight;
 *  - "missing" counts due items with no number (even when no target is set yet).
 */

const DIRECTIONS = ['>=', '<='];
const FREQUENCIES = ['weekly', 'monthly', 'quarterly'];
const BASIS_CODES = ['A', 'V', 'C', 'U'];
/** A department below this score two weeks running needs a written correction plan. */
const LOW_SCORE = 70;
/** Entries are due by Thursday 17:00 Cairo time of their week. */
const DEADLINE_DAY_OFFSET = 4;
const DEADLINE_TIME = '17:00';
const TIME_ZONE = 'Africa/Cairo';

function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** First day (Sunday) of week `week` (1-based). */
function weekStart(startsOn, week) {
  return addDays(startsOn, (Number(week) - 1) * 7);
}

/** Which week a date falls in, or null outside the scorecard. */
function weekForDate(startsOn, weeks, isoDate) {
  const diff = Math.floor((Date.parse(`${isoDate}T00:00:00Z`) - Date.parse(`${startsOn}T00:00:00Z`)) / 86400000);
  if (!Number.isFinite(diff) || diff < 0) return null;
  const week = Math.floor(diff / 7) + 1;
  return week <= weeks ? week : null;
}

/**
 * 0 = ordinary week, 1 = month-end week, 2 = quarter-end week.
 * The month-end week is the one holding the month's last Thursday (the
 * submission day), which is how the workbooks mark them.
 */
function weekFlag(startsOn, week) {
  const thursday = addDays(weekStart(startsOn, week), DEADLINE_DAY_OFFSET);
  const nextThursday = addDays(thursday, 7);
  if (thursday.slice(5, 7) === nextThursday.slice(5, 7)) return 0;
  const month = Number(thursday.slice(5, 7));
  return month % 3 === 0 ? 2 : 1;
}

function isDue(item, week, flag) {
  if (week < item.from_week || week > item.to_week) return false;
  if (item.frequency === 'monthly') return flag >= 1;
  if (item.frequency === 'quarterly') return flag === 2;
  return true;
}

function hasNumber(value) {
  return value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
}

/** true / false, or null when there is no number or no target to judge against. */
function passes(item, value) {
  if (!hasNumber(value) || !hasNumber(item.target)) return null;
  const v = Number(value);
  const t = Number(item.target);
  return item.direction === '<=' ? v <= t : v >= t;
}

function ratio(passed, counted) {
  return counted > 0 ? (passed / counted) * 100 : null;
}

/**
 * Scores one week.
 * @param items scorecard items
 * @param values Map item id → number (or null) for this week
 */
function scoreWeek(items, values, week, flag) {
  const bySection = new Map();
  let passed = 0;
  let counted = 0;
  let missing = 0;
  let due = 0;
  for (const item of items) {
    if (!isDue(item, week, flag)) continue;
    due += 1;
    const value = values.get(item.id);
    if (!hasNumber(value)) missing += 1;
    const ok = passes(item, value);
    if (!bySection.has(item.section)) bySection.set(item.section, { section: item.section, passed: 0, counted: 0 });
    if (ok === null) continue;
    const weight = Number(item.weight) || 1;
    const s = bySection.get(item.section);
    s.counted += weight;
    counted += weight;
    if (ok) {
      s.passed += weight;
      passed += weight;
    }
  }
  return {
    sections: [...bySection.values()].map((s) => ({ ...s, score: ratio(s.passed, s.counted) })),
    passed,
    counted,
    score: ratio(passed, counted),
    missing,
    due,
  };
}

/** Share of due weeks with a number in which the item met its target (0–1), or null. */
function hitRate(item, valuesByWeek, startsOn) {
  let hits = 0;
  let counted = 0;
  for (const [week, value] of valuesByWeek) {
    if (!isDue(item, week, weekFlag(startsOn, week))) continue;
    const ok = passes(item, value);
    if (ok === null) continue;
    counted += 1;
    if (ok) hits += 1;
  }
  return counted ? hits / counted : null;
}

/** Cairo wall-clock "YYYY-MM-DDTHH:MM" for an instant. */
function cairoLocal(instant) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(new Date(instant))
      .map((p) => [p.type, p.value])
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

function deadlineFor(startsOn, week) {
  return `${addDays(weekStart(startsOn, week), DEADLINE_DAY_OFFSET)}T${DEADLINE_TIME}`;
}

/** Entered after Thursday 17:00 Cairo time of its week. */
function isLate(startsOn, week, enteredAt) {
  if (!enteredAt) return false;
  return cairoLocal(enteredAt) > deadlineFor(startsOn, week);
}

/** Week numbers where the score is below 70% for the second week running (or more). */
function lowStreaks(scores) {
  const flagged = [];
  for (let i = 1; i < scores.length; i += 1) {
    const prev = scores[i - 1];
    const cur = scores[i];
    if (prev !== null && cur !== null && prev < LOW_SCORE && cur < LOW_SCORE) flagged.push(i + 1);
  }
  return flagged;
}

const TEXT_LIMITS = { section: 120, label: 300, definition: 500, data_source: 200, basis_note: 500 };

/**
 * Checks one scorecard item typed in the PMS (add or edit). Same rules as the workbook import.
 * Returns the cleaned item and a list of problems (empty when it can be saved).
 */
function validateItemInput(input, weeks) {
  const src = input || {};
  const str = (v) => (v === null || v === undefined ? '' : String(v).replace(/\s+/g, ' ').trim());
  const int = (v) => (v === '' || v === null || v === undefined ? NaN : Number(v));
  const rawDir = str(src.direction);
  const rawTarget = str(src.target).replace(/,/g, '');
  const item = {
    section: str(src.section),
    label: str(src.label),
    definition: str(src.definition) || null,
    data_source: str(src.data_source) || null,
    direction: rawDir === '≥' || rawDir === '>=' ? '>=' : rawDir === '≤' || rawDir === '<=' ? '<=' : null,
    target: rawTarget === '' ? null : Number(rawTarget),
    from_week: int(src.from_week),
    to_week: int(src.to_week),
    weight: int(src.weight),
    basis: str(src.basis).toUpperCase() || null,
    basis_note: str(src.basis_note) || null,
    frequency: str(src.frequency).toLowerCase(),
  };
  const problems = [];
  if (!item.section) problems.push('Section is required');
  if (!item.label) problems.push('Item text is required');
  for (const [key, max] of Object.entries(TEXT_LIMITS)) {
    if (item[key] && item[key].length > max) problems.push(`${key.replace('_', ' ')} is too long (max ${max} characters)`);
  }
  if (!item.direction) problems.push('Direction must be ≥ or ≤');
  if (item.target !== null && !Number.isFinite(item.target)) problems.push('Target must be a number');
  if (!Number.isInteger(item.from_week) || !Number.isInteger(item.to_week) || item.from_week < 1 || item.to_week > weeks) {
    problems.push(`Weeks must be between 1 and ${weeks}`);
  } else if (item.from_week > item.to_week) {
    problems.push('From week must be on or before To week');
  }
  if (!Number.isInteger(item.weight) || item.weight < 1 || item.weight > 5) problems.push('Weight must be 1 to 5');
  if (!FREQUENCIES.includes(item.frequency)) problems.push('Frequency must be weekly, monthly or quarterly');
  if (item.basis && !BASIS_CODES.includes(item.basis)) problems.push('Status must be A, V, C or U');
  return { item, problems };
}

module.exports = {
  validateItemInput,
  DIRECTIONS,
  FREQUENCIES,
  BASIS_CODES,
  LOW_SCORE,
  TIME_ZONE,
  addDays,
  weekStart,
  weekForDate,
  weekFlag,
  isDue,
  hasNumber,
  passes,
  scoreWeek,
  hitRate,
  cairoLocal,
  deadlineFor,
  isLate,
  lowStreaks,
};
