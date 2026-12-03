const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { coversStaff, holidayFor, emergencyDates, cleanEmergencyHoliday } = require('./emergencyHolidays');

const rain = { id: 1, start_date: '2026-12-10', end_date: '2026-12-11', reason: 'Heavy rain', applies_to: 'all', roles: [], staff_ids: [] };
const ops = { id: 2, start_date: '2026-12-15', end_date: '2026-12-15', reason: 'Road to Sokhna closed', applies_to: 'roles', roles: ['operations', 'operations_supervisor'], staff_ids: [] };
const two = { id: 3, start_date: '2026-12-20', end_date: '2026-12-20', reason: 'Flooding in Dokki', applies_to: 'staff', roles: [], staff_ids: [7, 9] };
const amira = { id: 7, role: 'reservations' };
const omar = { id: 9, role: 'operations' };

describe('Emergency paid holidays', () => {
  it('covers everyone, some roles, or some people', () => {
    assert.equal(coversStaff(rain, amira), true);
    assert.equal(coversStaff(ops, amira), false);
    assert.equal(coversStaff(ops, omar), true);
    assert.equal(coversStaff(two, amira), true);
    assert.equal(coversStaff(two, { id: 8, role: 'reservations' }), false);
  });

  it('finds the holiday for a person on a date', () => {
    const all = [rain, ops, two];
    assert.equal(holidayFor(all, amira, '2026-12-11')?.id, 1);
    assert.equal(holidayFor(all, amira, '2026-12-12'), null);
    assert.equal(holidayFor(all, amira, '2026-12-15'), null);
    assert.equal(holidayFor(all, omar, '2026-12-15')?.id, 2);
  });

  it('lists the covered dates inside a range only', () => {
    assert.deepEqual([...emergencyDates([rain, ops], omar, '2026-12-11', '2026-12-31')].sort(), ['2026-12-11', '2026-12-15']);
    assert.deepEqual([...emergencyDates([rain], amira, '2026-12-01', '2026-12-09')], []);
  });

  it('checks what HR sends', () => {
    const ok = cleanEmergencyHoliday({ start_date: '2026-12-10', end_date: '2026-12-11', reason: '  Heavy rain  ', applies_to: 'all' });
    assert.deepEqual(ok, { start_date: '2026-12-10', end_date: '2026-12-11', reason: 'Heavy rain', applies_to: 'all', roles: [], staff_ids: [], days: 2 });
    assert.equal(cleanEmergencyHoliday({ start_date: '2026-12-10', reason: 'Storm', applies_to: 'all' }).end_date, '2026-12-10');
    const bad = (body, re) => assert.throws(() => cleanEmergencyHoliday(body, { knownRoles: ['operations'] }), re);
    bad({ start_date: '2026-12-10', end_date: '2026-12-09', reason: 'Rain' }, /before the first day/);
    bad({ start_date: '2026-12-01', end_date: '2027-01-15', reason: 'Rain' }, /at most 31 days/);
    bad({ start_date: '2026-12-10', reason: 'R' }, /reason/);
    bad({ start_date: '2026-12-10', reason: 'Rain', applies_to: 'roles', roles: [] }, /at least one role/);
    bad({ start_date: '2026-12-10', reason: 'Rain', applies_to: 'roles', roles: ['pilot'] }, /Unknown role/);
    bad({ start_date: '2026-12-10', reason: 'Rain', applies_to: 'staff', staff_ids: ['x'] }, /at least one person/);
    bad({ start_date: '2026-12-10', reason: 'Rain', applies_to: 'everyone' }, /who it applies to/);
  });
});
