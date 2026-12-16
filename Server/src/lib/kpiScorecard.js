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

/** An item's steps (targets that change by week), or null when it has one target for all its weeks. */
function itemSteps(item) {
  return Array.isArray(item?.steps) && item.steps.length ? item.steps : null;
}

/** The target and weight that apply in a week, or null when the item does not run that week. */
function stepAt(item, week) {
  const w = Number(week);
  const steps = itemSteps(item);
  if (!steps) return w >= Number(item.from_week) && w <= Number(item.to_week) ? { target: item.target, weight: item.weight } : null;
  const step = steps.find((x) => w >= Number(x.from_week) && w <= Number(x.to_week));
  if (!step) return null;
  const target = step.target === null || step.target === undefined || step.target === '' ? null : Number(step.target);
  return { target, weight: Number(step.weight) || Number(item.weight) || 1 };
}

/** The item as it stands in a week (that week's target and weight), or null when it does not run. */
function itemAtWeek(item, week) {
  const step = stepAt(item, week);
  return step ? { ...item, target: step.target, weight: step.weight } : null;
}

function isDue(item, week, flag) {
  if (!stepAt(item, week)) return false;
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
    const at = itemAtWeek(item, week);
    const ok = passes(at, value);
    if (!bySection.has(item.section)) bySection.set(item.section, { section: item.section, passed: 0, counted: 0 });
    if (ok === null) continue;
    const weight = Number(at.weight) || 1;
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
    const ok = passes(itemAtWeek(item, week), value);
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

const MAX_STEPS = 12;

/**
 * Cleans a list of steps ({ from_week, to_week, target, weight }) typed in the PMS or read from a file.
 * Returns the sorted list, steps (null when fewer than two: one target for all weeks) and problems.
 */
function normalizeSteps(raw, weeks) {
  if (raw === null || raw === undefined || raw === '') return { list: [], steps: null, problems: [] };
  if (!Array.isArray(raw)) return { list: [], steps: null, problems: ['Targets by week must be a list'] };
  if (raw.length > MAX_STEPS) return { list: [], steps: null, problems: [`At most ${MAX_STEPS} target steps`] };
  const problems = [];
  const list = raw.map((x, i) => {
    const n = i + 1;
    const from = Number(x?.from_week);
    const to = Number(x?.to_week);
    const rawTarget = x?.target === null || x?.target === undefined ? '' : String(x.target).replace(/,/g, '').trim();
    const target = rawTarget === '' ? null : Number(rawTarget);
    const weight = Number(x?.weight);
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to > weeks || from > to) {
      problems.push(`Step ${n}: weeks must be between 1 and ${weeks}, From ≤ To`);
    }
    if (target !== null && !Number.isFinite(target)) problems.push(`Step ${n}: target must be a number`);
    if (!Number.isInteger(weight) || weight < 1 || weight > 5) problems.push(`Step ${n}: weight must be 1 to 5`);
    return { from_week: from, to_week: to, target, weight };
  });
  list.sort((a, b) => a.from_week - b.from_week);
  for (let i = 1; i < list.length; i += 1) {
    if (list[i].from_week <= list[i - 1].to_week) problems.push(`Steps overlap: weeks ${list[i - 1].from_week}–${list[i - 1].to_week} and ${list[i].from_week}–${list[i].to_week}`);
  }
  if (problems.length) return { list: [], steps: null, problems };
  return { list, steps: list.length >= 2 ? list : null, problems };
}

/** Item text for matching: brackets ("(الموسم)", "(تراكمي)") and spacing don't make a different item. */
function matchLabel(item) {
  return String(item.label || '').replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
}

/** Rows can only be the same item within one section, direction and frequency. */
function bucketKey(item) {
  return [String(item.section || '').trim().toLowerCase(), item.direction, item.frequency].join('|');
}

/** One label is the other, or starts with it as whole words ("… الجديدة" and "… الجديدة الأسبوع ده"), at least 3 words. */
const MIN_STEM_WORDS = 3;
function sameLabel(stem, label) {
  if (stem === label) return true;
  return stem.split(' ').length >= MIN_STEM_WORDS && label.startsWith(`${stem} `);
}

function windowsOf(item) {
  const steps = itemSteps(item);
  if (steps) return steps.map((x) => ({ from_week: Number(x.from_week), to_week: Number(x.to_week), target: x.target === null || x.target === undefined ? null : Number(x.target), weight: Number(x.weight) }));
  return [{ from_week: Number(item.from_week), to_week: Number(item.to_week), target: item.target === null || item.target === undefined ? null : Number(item.target), weight: Number(item.weight) }];
}

/**
 * Rows of one scorecard that repeat an item only to change its target over the weeks
 * (same section, text, direction and frequency; weeks that don't overlap).
 * Returns one plan per group: keep the lowest-numbered row with all the steps, absorb the others.
 */
function mergeRepeatedItems(items) {
  const buckets = new Map();
  for (const item of items) {
    const key = bucketKey(item);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(item);
  }
  // Within a bucket, shorter labels first, so each group's stem is its shortest label.
  const groups = [];
  for (const bucket of buckets.values()) {
    const clusters = [];
    for (const item of [...bucket].sort((a, b) => matchLabel(a).length - matchLabel(b).length || a.item_no - b.item_no)) {
      const label = matchLabel(item);
      const found = clusters.find((c) => sameLabel(c.stem, label));
      if (found) found.items.push(item);
      else clusters.push({ stem: label, items: [item] });
    }
    groups.push(...clusters.map((c) => c.items));
  }
  const plans = [];
  for (const group of groups) {
    if (group.length < 2) continue;
    const steps = group.flatMap(windowsOf).sort((a, b) => a.from_week - b.from_week);
    if (steps.some((x, i) => i > 0 && x.from_week <= steps[i - 1].to_week)) continue;
    const sorted = [...group].sort((a, b) => a.item_no - b.item_no);
    plans.push({ keep: sorted[0], absorb: sorted.slice(1), steps });
  }
  return plans;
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
    steps: null,
  };
  const problems = [];
  // Targets by week: the item's weeks, first target and first weight come from the steps.
  const stepped = normalizeSteps(src.steps, weeks);
  problems.push(...stepped.problems);
  if (stepped.list.length) {
    const first = stepped.list[0];
    item.from_week = first.from_week;
    item.to_week = stepped.list[stepped.list.length - 1].to_week;
    item.target = first.target;
    item.weight = first.weight;
    item.steps = stepped.steps;
  }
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
  itemSteps,
  stepAt,
  itemAtWeek,
  normalizeSteps,
  mergeRepeatedItems,
  hasNumber,
  passes,
  scoreWeek,
  hitRate,
  cairoLocal,
  deadlineFor,
  isLate,
  lowStreaks,
};
