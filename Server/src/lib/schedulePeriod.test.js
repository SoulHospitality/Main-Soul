const test = require('node:test');
const assert = require('node:assert/strict');
const { schedulePeriod, scheduleMonthFor } = require('./schedulePeriod');

test('a schedule month runs from the 26th of the month before to the 25th', () => {
  assert.deepEqual(schedulePeriod('2026-12'), { from: '2026-11-26', to: '2026-12-25' });
  assert.deepEqual(schedulePeriod('2027-01'), { from: '2026-12-26', to: '2027-01-25' });
  assert.deepEqual(schedulePeriod('2027-03'), { from: '2027-02-26', to: '2027-03-25' });
});

test('the 26th onwards belongs to the next schedule month', () => {
  assert.equal(scheduleMonthFor('2026-12-08'), '2026-12');
  assert.equal(scheduleMonthFor('2026-12-25'), '2026-12');
  assert.equal(scheduleMonthFor('2026-12-26'), '2027-01');
  assert.equal(scheduleMonthFor('2026-11-30'), '2026-12');
});
