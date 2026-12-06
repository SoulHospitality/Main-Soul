const test = require('node:test');
const assert = require('node:assert/strict');
const { dashboardPeriod } = require('./dashboardPeriod');

const clampFrom = (d) => (d < '2026-01-01' ? '2026-01-01' : d);
const base = { today: '2026-12-06', clampFrom };

test('default is this month to date', () => {
  assert.deepEqual(dashboardPeriod({ ...base, isCeo: true }), { from: '2026-12-01', to: '2026-12-06', custom: false });
});

test('dates from anyone but the CEO are ignored', () => {
  assert.deepEqual(dashboardPeriod({ ...base, isCeo: false, from: '2026-01-01', to: '2026-06-30' }), {
    from: '2026-12-01',
    to: '2026-12-06',
    custom: false,
  });
});

test('the CEO can pick a period', () => {
  assert.deepEqual(dashboardPeriod({ ...base, isCeo: true, from: '2026-11-01', to: '2026-11-30' }), {
    from: '2026-11-01',
    to: '2026-11-30',
    custom: true,
  });
});

test('start is clamped to the books start', () => {
  assert.equal(dashboardPeriod({ ...base, isCeo: true, from: '2025-06-01', to: '2026-03-01' }).from, '2026-01-01');
  assert.ok(dashboardPeriod({ ...base, isCeo: true, from: '2025-01-01', to: '2025-02-01' }).error);
});

test('bad input is refused', () => {
  for (const [from, to] of [
    ['2026-13-01', '2026-12-01'],
    ['2026-02-30', '2026-03-01'],
    ['yesterday', '2026-12-01'],
    ['2026-12-05', '2026-12-01'],
    ['2026-01-01', '2030-01-01'],
    ['2026-01-01', undefined],
  ]) {
    assert.ok(dashboardPeriod({ ...base, isCeo: true, from, to }).error, `${from}..${to}`);
  }
});
