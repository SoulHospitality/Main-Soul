const test = require('node:test');
const assert = require('node:assert/strict');
const {
  weekStart,
  weekFlag,
  weekForDate,
  isDue,
  passes,
  scoreWeek,
  hitRate,
  isLate,
  lowStreaks,
} = require('./kpiScorecard');

const START = '2027-01-03';

test('weeks run Sunday to Saturday from the scorecard start', () => {
  assert.equal(weekStart(START, 1), '2027-01-03');
  assert.equal(weekStart(START, 2), '2027-01-10');
  assert.equal(weekStart(START, 26), '2027-06-27');
  assert.equal(weekForDate(START, 26, '2027-01-03'), 1);
  assert.equal(weekForDate(START, 26, '2027-01-09'), 1);
  assert.equal(weekForDate(START, 26, '2027-01-10'), 2);
  assert.equal(weekForDate(START, 26, '2027-01-02'), null);
  assert.equal(weekForDate(START, 26, '2027-07-04'), null);
});

test('month-end and quarter-end weeks match the department workbooks', () => {
  // Row 3 of every 2027 checklist workbook.
  const fromWorkbook = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 2, 0];
  const computed = fromWorkbook.map((_, i) => weekFlag(START, i + 1));
  assert.deepEqual(computed, fromWorkbook);
});

const weekly = { id: 1, section: 'A', direction: '>=', target: 10, from_week: 1, to_week: 26, weight: 2, frequency: 'weekly' };

test('an item is due only inside its weeks and on its frequency', () => {
  assert.equal(isDue(weekly, 1, 0), true);
  assert.equal(isDue({ ...weekly, from_week: 5 }, 4, 1), false);
  assert.equal(isDue({ ...weekly, to_week: 8 }, 9, 0), false);
  assert.equal(isDue({ ...weekly, frequency: 'monthly' }, 3, 0), false);
  assert.equal(isDue({ ...weekly, frequency: 'monthly' }, 4, 1), true);
  assert.equal(isDue({ ...weekly, frequency: 'monthly' }, 12, 2), true);
  assert.equal(isDue({ ...weekly, frequency: 'quarterly' }, 4, 1), false);
  assert.equal(isDue({ ...weekly, frequency: 'quarterly' }, 12, 2), true);
});

test('pass follows the direction and includes the target itself', () => {
  assert.equal(passes(weekly, 10), true);
  assert.equal(passes(weekly, 9.99), false);
  assert.equal(passes({ ...weekly, direction: '<=', target: 0 }, 0), true);
  assert.equal(passes({ ...weekly, direction: '<=', target: 0 }, 1), false);
  assert.equal(passes({ ...weekly, target: null }, 5), null);
  assert.equal(passes(weekly, null), null);
});

test('section and department scores are passed weight over counted weight', () => {
  const items = [
    { ...weekly, id: 1, section: 'A', weight: 3 },
    { ...weekly, id: 2, section: 'A', weight: 1 },
    { ...weekly, id: 3, section: 'B', weight: 2, direction: '<=', target: 0 },
    { ...weekly, id: 4, section: 'B', weight: 2, target: null }, // target not set: not scored, still expected
    { ...weekly, id: 5, section: 'B', weight: 2 }, // left empty
  ];
  const values = new Map([[1, 12], [2, 3], [3, 0], [4, 7]]);
  const r = scoreWeek(items, values, 1, 0);
  assert.equal(r.sections.find((s) => s.section === 'A').score, 75); // 3 of 4
  assert.equal(r.sections.find((s) => s.section === 'B').score, 100); // 2 of 2
  assert.equal(r.score, (5 / 6) * 100);
  assert.equal(r.missing, 1);
  assert.equal(r.due, 5);
});

test('a week with nothing counted has no score', () => {
  const r = scoreWeek([weekly], new Map(), 1, 0);
  assert.equal(r.score, null);
  assert.equal(r.missing, 1);
});

test('hit rate counts only due weeks with a number', () => {
  const values = new Map([[1, 12], [2, 5], [3, 10], [4, null]]);
  assert.equal(hitRate({ ...weekly, to_week: 4 }, values, START), 2 / 3);
  assert.equal(hitRate({ ...weekly, target: null }, values, START), null);
});

test('entries after Thursday 5 PM Cairo time are late', () => {
  // Week 1 Thursday is 2027-01-07; Cairo is UTC+2 in winter.
  assert.equal(isLate(START, 1, '2027-01-07T14:59:00Z'), false);
  assert.equal(isLate(START, 1, '2027-01-07T15:01:00Z'), true);
  // Summer time (UTC+3): week 26 Thursday is 2027-07-01.
  assert.equal(isLate(START, 26, '2027-07-01T13:59:00Z'), false);
  assert.equal(isLate(START, 26, '2027-07-01T14:01:00Z'), true);
});

test('a department below 70% two weeks running is flagged from the second week', () => {
  assert.deepEqual(lowStreaks([80, 65, 60, 72, 50, null, 40, 69]), [3, 8]);
  assert.deepEqual(lowStreaks([69.9, 70, 69]), []);
});

// Items typed in the PMS (add / edit).
const { validateItemInput } = require('./kpiScorecard');

const good = {
  section: 'Cash & Banks', label: 'Bank reconciliation done', definition: '1 = done', data_source: 'Books',
  direction: '≥', target: '1', from_week: 1, to_week: 26, weight: 3, basis: 'v', basis_note: '', frequency: 'Weekly',
};

test('a complete item is cleaned up and accepted', () => {
  const { item, problems } = validateItemInput(good, 26);
  assert.deepEqual(problems, []);
  assert.equal(item.direction, '>=');
  assert.equal(item.target, 1);
  assert.equal(item.basis, 'V');
  assert.equal(item.basis_note, null);
  assert.equal(item.frequency, 'weekly');
});

test('an empty target means no target yet', () => {
  const { item, problems } = validateItemInput({ ...good, target: '' }, 26);
  assert.deepEqual(problems, []);
  assert.equal(item.target, null);
});

test('missing text, bad direction, weeks, weight and frequency are each reported', () => {
  const { problems } = validateItemInput(
    { ...good, section: ' ', label: '', direction: '=', from_week: 5, to_week: 30, weight: 7, frequency: 'daily', basis: 'X', target: 'abc' },
    26
  );
  assert.equal(problems.length, 8);
});

test('From week after To week is refused', () => {
  const { problems } = validateItemInput({ ...good, from_week: 10, to_week: 4 }, 26);
  assert.equal(problems.length, 1);
});

test('very long text is refused', () => {
  const { problems } = validateItemInput({ ...good, label: 'x'.repeat(301) }, 26);
  assert.equal(problems.length, 1);
});

// HR oversight numbers, read from the scorecards themselves.
const { oversightFor } = require('./kpiScorecardOversight');
const { median } = require('./kpiScorecardAutoExtra');

test('oversight: a card is on time only when every due item has a number by Thursday 5 PM', () => {
  const card = (id, items) => ({ starts_on: '2027-01-03', weeks: 26, items });
  const cards = [
    card(1, [{ id: 1, from_week: 1, to_week: 26, frequency: 'weekly' }, { id: 2, from_week: 1, to_week: 26, frequency: 'weekly' }]),
    card(2, [{ id: 3, from_week: 1, to_week: 26, frequency: 'weekly' }]),
    card(3, [{ id: 4, from_week: 1, to_week: 26, frequency: 'weekly' }]),
    card(4, [{ id: 5, from_week: 5, to_week: 26, frequency: 'weekly' }]), // nothing due in week 1: not counted
  ];
  const entries = new Map([
    [1, { source: 'manual', entered_at: '2027-01-07T10:00:00Z' }],
    [2, { source: 'auto', entered_at: '2027-01-09T10:00:00Z' }], // saved by Soul OS after the deadline: still on time
    [3, { source: 'manual', entered_at: '2027-01-07T16:30:00Z', checked_at: '2027-01-08', check_ok: true }], // 18:30 Cairo: late
    [4, { source: 'manual', entered_at: '2027-01-06T08:00:00Z', checked_at: '2027-01-08', check_ok: false }],
  ]);
  const r = oversightFor(cards, entries, 1);
  assert.equal(r.onTimeShare, 2 / 3);
  assert.equal(r.checked, 2);
  assert.equal(r.wrong, 1);
});

test('oversight: no due items anywhere means no share', () => {
  assert.equal(oversightFor([], new Map(), 1).onTimeShare, null);
});

test('median of first-reply times', () => {
  assert.equal(median([]), null);
  assert.equal(median([300, 60, 120]), 120);
  assert.equal(median([60, 120, 180, 600]), 150);
});
