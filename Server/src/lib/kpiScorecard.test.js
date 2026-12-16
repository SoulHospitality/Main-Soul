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

const { describe, it } = require('node:test');

describe('targets that step up by week', () => {
  const { stepAt, itemAtWeek, mergeRepeatedItems, normalizeSteps } = require('./kpiScorecard');
  const stepped = {
    id: 1, section: 'S', direction: '>=', frequency: 'weekly', target: 159, weight: 3, from_week: 1, to_week: 21,
    steps: [
      { from_week: 1, to_week: 4, target: 13, weight: 3 },
      { from_week: 14, to_week: 21, target: 33, weight: 2 },
    ],
  };

  it('uses the step that covers the week, and is not due in a gap', () => {
    assert.deepEqual(stepAt(stepped, 2), { target: 13, weight: 3 });
    assert.deepEqual(stepAt(stepped, 14), { target: 33, weight: 2 });
    assert.equal(stepAt(stepped, 8), null);
    assert.equal(isDue(stepped, 8, 0), false);
    assert.equal(isDue(stepped, 21, 0), true);
    assert.equal(isDue(stepped, 22, 0), false);
    assert.equal(itemAtWeek(stepped, 15).target, 33);
    assert.equal(itemAtWeek(stepped, 9), null);
  });

  it('items without steps keep their own weeks, target and weight', () => {
    const plain = { id: 2, from_week: 3, to_week: 5, target: 10, weight: 2, frequency: 'weekly' };
    assert.deepEqual(stepAt(plain, 4), { target: 10, weight: 2 });
    assert.equal(stepAt(plain, 6), null);
    assert.deepEqual(stepAt({ ...plain, steps: [] }, 4), { target: 10, weight: 2 });
  });

  it('scores each week against that week\'s target and weight', () => {
    // Week 2: 20 ≥ 13 passes with weight 3. Week 15: 20 < 33 fails with weight 2.
    const w2 = scoreWeek([stepped], new Map([[1, 20]]), 2, 0);
    assert.equal(w2.passed, 3);
    assert.equal(w2.counted, 3);
    const w15 = scoreWeek([stepped], new Map([[1, 20]]), 15, 0);
    assert.equal(w15.passed, 0);
    assert.equal(w15.counted, 2);
    assert.equal(scoreWeek([stepped], new Map([[1, 20]]), 8, 0).due, 0);
  });

  it('hit rate judges each week by its own step', () => {
    const startsOn = '2026-01-04';
    assert.equal(hitRate(stepped, new Map([[2, 20], [15, 40], [16, 20]]), startsOn), 2 / 3);
  });

  it('cleans steps: sorted, one step means none, overlaps and bad weeks refused', () => {
    assert.deepEqual(normalizeSteps([{ from_week: 9, to_week: 26, target: '0.9', weight: 3 }, { from_week: 1, to_week: 8, target: 0.7, weight: 3 }], 26).steps, [
      { from_week: 1, to_week: 8, target: 0.7, weight: 3 },
      { from_week: 9, to_week: 26, target: 0.9, weight: 3 },
    ]);
    assert.equal(normalizeSteps([{ from_week: 1, to_week: 8, target: 1, weight: 1 }], 26).steps, null);
    assert.equal(normalizeSteps(null, 26).steps, null);
    assert.ok(normalizeSteps([{ from_week: 1, to_week: 9, target: 1, weight: 1 }, { from_week: 9, to_week: 12, target: 2, weight: 1 }], 26).problems.length);
    assert.ok(normalizeSteps([{ from_week: 1, to_week: 30, target: 1, weight: 1 }, { from_week: 31, to_week: 32, target: 2, weight: 1 }], 26).problems.length);
    assert.ok(normalizeSteps([{ from_week: 1, to_week: 2, target: 1, weight: 9 }, { from_week: 3, to_week: 4, target: 2, weight: 1 }], 26).problems.length);
    assert.ok(normalizeSteps([{ from_week: 1, to_week: 2, target: 'x', weight: 1 }, { from_week: 3, to_week: 4, target: 2, weight: 1 }], 26).problems.length);
  });

  it('validates an item typed with steps and takes its weeks from them', () => {
    const { item, problems } = validateItemInput({
      section: 'S', label: 'L', direction: '>=', frequency: 'weekly', basis: 'A', weight: 1, from_week: 1, to_week: 1, target: 1,
      steps: [{ from_week: 1, to_week: 8, target: 150000, weight: 2 }, { from_week: 9, to_week: 17, target: 300000, weight: 2 }],
    }, 26);
    assert.deepEqual(problems, []);
    assert.equal(item.from_week, 1);
    assert.equal(item.to_week, 17);
    assert.equal(item.target, 150000);
    assert.equal(item.weight, 2);
    assert.equal(item.steps.length, 2);
    const bad = validateItemInput({ section: 'S', label: 'L', direction: '>=', frequency: 'weekly', weight: 1, from_week: 1, to_week: 2,
      steps: [{ from_week: 1, to_week: 5, target: 1, weight: 1 }, { from_week: 4, to_week: 6, target: 2, weight: 1 }] }, 26);
    assert.ok(bad.problems.some((p) => /overlap/i.test(p)));
  });

  describe('merging rows that repeat only to change the target', () => {
    const row = (item_no, label, from_week, to_week, target, extra = {}) => ({
      id: item_no * 10, item_no, section: 'Revenue', label, direction: '>=', frequency: 'weekly', from_week, to_week, target, weight: 2, steps: null, ...extra,
    });

    it('folds repeated rows into the lowest-numbered one, with a step each', () => {
      const plan = mergeRepeatedItems([
        row(16, 'قيمة الحجوزات الجديدة', 1, 8, 150000),
        row(17, 'قيمة الحجوزات الجديدة', 9, 17, 300000),
        row(18, 'قيمة الحجوزات الجديدة', 18, 26, 700000),
        row(19, 'شيء تاني', 1, 26, 5),
      ]);
      assert.equal(plan.length, 1);
      assert.equal(plan[0].keep.item_no, 16);
      assert.deepEqual(plan[0].absorb.map((i) => i.item_no), [17, 18]);
      assert.deepEqual(plan[0].steps.map((s) => [s.from_week, s.to_week, s.target]), [[1, 8, 150000], [9, 17, 300000], [18, 26, 700000]]);
    });

    it('treats a note in brackets as the same item', () => {
      const plan = mergeRepeatedItems([
        row(3, 'حجوزات جاية من بروكرز', 1, 17, 2),
        row(4, 'حجوزات جاية من بروكرز (الموسم)', 18, 26, 8),
      ]);
      assert.equal(plan.length, 1);
      assert.equal(plan[0].keep.item_no, 3);
    });

    it('treats a label that starts with the other one (whole words) as the same item', () => {
      const plan = mergeRepeatedItems([
        row(5, 'متوسط وقت أول رد على استفسارات المنصات والموقع (8 ص – 12 بالليل)', 1, 12, 15, { direction: '<=' }),
        row(6, 'متوسط وقت أول رد (بعد تشغيل النظام الموحد)', 13, 26, 5, { direction: '<=' }),
        row(14, 'نصيب المنصات والموقع من قيمة الحجوزات الجديدة الأسبوع ده', 1, 13, 0.1),
        row(15, 'نصيب المنصات والموقع من قيمة الحجوزات الجديدة', 14, 26, 0.15),
      ]);
      assert.deepEqual(plan.map((p) => [p.keep.item_no, p.absorb.map((a) => a.item_no)]), [[5, [6]], [14, [15]]]);
    });

    it('does not match on a short or partial-word start', () => {
      assert.equal(mergeRepeatedItems([row(1, 'Units signed', 1, 9, 1), row(2, 'Units signed in Galala', 10, 20, 2)]).length, 0);
      assert.equal(mergeRepeatedItems([row(1, 'New units listed online', 1, 9, 1), row(2, 'New units listed onlineX', 10, 20, 2)]).length, 0);
    });

    it('keeps different weights per step and allows a gap', () => {
      const plan = mergeRepeatedItems([
        row(2, 'وحدات جديدة', 1, 4, 13, { weight: 2 }),
        row(3, 'وحدات جديدة', 14, 21, 33, { weight: 3 }),
      ]);
      assert.deepEqual(plan[0].steps, [
        { from_week: 1, to_week: 4, target: 13, weight: 2 },
        { from_week: 14, to_week: 21, target: 33, weight: 3 },
      ]);
    });

    it('leaves rows alone when weeks overlap, or the direction, frequency or section differs', () => {
      assert.equal(mergeRepeatedItems([row(1, 'A', 1, 10, 1), row(2, 'A', 10, 20, 2)]).length, 0);
      assert.equal(mergeRepeatedItems([row(1, 'A', 1, 9, 1), row(2, 'A', 10, 20, 2, { direction: '<=' })]).length, 0);
      assert.equal(mergeRepeatedItems([row(1, 'A', 1, 9, 1), row(2, 'A', 10, 20, 2, { frequency: 'monthly' })]).length, 0);
      assert.equal(mergeRepeatedItems([row(1, 'A', 1, 9, 1), row(2, 'A', 10, 20, 2, { section: 'Other' })]).length, 0);
    });

    it('adds a new row to an item that already has steps, and does nothing the second time', () => {
      const merged = row(16, 'B', 1, 17, 150000, { steps: [{ from_week: 1, to_week: 8, target: 150000, weight: 2 }, { from_week: 9, to_week: 17, target: 300000, weight: 2 }] });
      const plan = mergeRepeatedItems([merged, row(18, 'B', 18, 26, 700000)]);
      assert.equal(plan[0].steps.length, 3);
      assert.equal(mergeRepeatedItems([{ ...merged, steps: plan[0].steps, to_week: 26 }]).length, 0);
    });
  });
});

describe('one list of measures for personal KPIs and checklists', () => {
  const { personMeasureFor, totalsByPerson } = require('./kpiMeasures');
  it('finds the per-person measure behind a checklist item', () => {
    assert.deepEqual(personMeasureFor('owner_leads'), { key: 'owner_leads', area: null, sinceStart: false });
    assert.deepEqual(personMeasureFor('units_signed_north_coast'), { key: 'units_signed', area: 'north_coast', sinceStart: false });
    assert.deepEqual(personMeasureFor('units_signed_new_cairo_total'), { key: 'units_signed', area: 'new_cairo', sinceStart: true });
    assert.deepEqual(personMeasureFor('units_approved_sokhna_gouna'), { key: 'units_inspected', area: 'sokhna_gouna', sinceStart: false });
    assert.equal(personMeasureFor('double_bookings'), null);
    assert.equal(personMeasureFor('units_signed_mars'), null);
    assert.equal(personMeasureFor(null), null);
  });
  it('adds up each person across days, largest first', () => {
    assert.deepEqual(totalsByPerson([{ staff_id: 2, day: 'a', amount: 1 }, { staff_id: 1, day: 'a', amount: 2 }, { staff_id: 2, day: 'b', amount: 2 }]), [
      { staff_id: 2, amount: 3 },
      { staff_id: 1, amount: 2 },
    ]);
  });
});

describe('checklist reminders and the Sunday summary', () => {
  const { missingReminders, weeklyDigest } = require('./kpiScorecardReminders');
  const card = (id, title, score, missing, members, failing = []) => ({ id, title, week: 3, score, missing, due: 10, members, failing });

  it('reminds the people on a checklist that still has missing numbers', () => {
    const r = missingReminders([card(1, 'Sales', 50, 3, [7, 8]), card(2, 'Finance', 90, 0, [9]), card(3, 'HR', null, 4, [])]);
    assert.equal(r.length, 1);
    assert.deepEqual(r[0].userIds, [7, 8]);
    assert.match(r[0].title, /Sales: 3 numbers missing/);
    assert.match(r[0].message, /week 3.*Thursday 5 PM/i);
    assert.match(missingReminders([card(1, 'Sales', 50, 1, [7])])[0].title, /1 number missing/);
  });

  it('summarises last week for the CEO and HR', () => {
    const d = weeklyDigest([
      card(1, 'Sales', 55, 2, [], [{ label: 'حجوزات من بروكرز', hit_rate: 0, weight: 3 }, { label: 'Broker contracts', hit_rate: 0.5, weight: 1 }]),
      card(2, 'Finance', 90, 0, [], [{ label: 'Bank reconciliation', hit_rate: 0.2, weight: 2 }]),
      card(3, 'HR', 64, 1, [], []),
      card(4, 'Tech', null, 5, [], []),
    ]);
    assert.match(d.title, /last week/i);
    assert.match(d.message, /Average 70% across 3 departments/);
    assert.match(d.message, /Below 70%: Sales 55%, HR 64%/);
    assert.match(d.message, /Missing numbers: 8 in 3 departments/);
    assert.match(d.message, /Weakest items: Sales – حجوزات من بروكرز \(0%\); Finance – Bank reconciliation \(20%\); Sales – Broker contracts \(50%\)/);
  });

  it('says so when nothing was entered', () => {
    const d = weeklyDigest([card(1, 'Sales', null, 0, [])]);
    assert.match(d.message, /No department has a score/);
    assert.equal(weeklyDigest([]), null);
  });
});
