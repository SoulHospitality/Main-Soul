const test = require('node:test');
const assert = require('node:assert/strict');
const { cleanSheetInput, hiringSummary } = require('./hiringSheet');

test('a new sheet row needs a name; the rest is optional and tidied', () => {
  assert.equal(cleanSheetInput({}, { create: true }).error, 'Candidate name is required');
  const { values, error } = cleanSheetInput(
    { full_name: '  Mona Adel ', phone: '+20 100 123 4567', current_salary: '15,000', expected_salary: 20000, hr_status: 'accepted', source: 'Headhunted', sheet_date: '2026-12-08', department: ' Sales ' },
    { create: true }
  );
  assert.equal(error, null);
  assert.deepEqual(values, {
    full_name: 'Mona Adel', phone: '+20 100 123 4567', current_salary: 15000, expected_salary: 20000,
    hr_status: 'Accepted', source: 'headhunted', sheet_date: '2026-12-08', department: 'Sales',
  });
});

test('bad values are refused with a clear message', () => {
  assert.match(cleanSheetInput({ hr_status: 'Hired?' }).error, /HR status/);
  assert.match(cleanSheetInput({ current_salary: 'a lot' }).error, /Current salary/);
  assert.match(cleanSheetInput({ expected_salary: -5 }).error, /Expected salary/);
  assert.match(cleanSheetInput({ sheet_date: '08/12/2026' }).error, /Date/);
  assert.match(cleanSheetInput({ phone: 'call me' }).error, /phone/);
  assert.match(cleanSheetInput({ email: 'nope' }).error, /email/);
  assert.match(cleanSheetInput({ source: 'friend' }).error, /Source/);
});

test('an edit only touches the fields sent; blanks clear optional fields', () => {
  assert.deepEqual(cleanSheetInput({ feedback: 'Strong', company: '' }).values, { feedback: 'Strong', company: null });
  assert.match(cleanSheetInput({ full_name: '  ' }).error, /name/);
  assert.equal(cleanSheetInput({ id: 'x', created_at: 'y', resume_url: 'z' }).values && Object.keys(cleanSheetInput({ id: 'x', created_at: 'y', resume_url: 'z' }).values).length, 0);
});

test('summary works out rates, sources, salaries, departments and months', () => {
  const rows = [
    { hr_status: 'Accepted', source: 'website', department: 'Sales', current_salary: 10000, expected_salary: 14000, sheet_date: '2026-11-03' },
    { hr_status: 'Rejected', source: 'website', department: 'Sales', current_salary: null, expected_salary: 12000, sheet_date: '2026-11-20' },
    { hr_status: 'Pending', source: 'website', department: 'HR', current_salary: 8000, expected_salary: null, sheet_date: '2026-12-01' },
    { hr_status: 'Accepted', source: 'headhunted', department: null, current_salary: '20000', expected_salary: '26000', sheet_date: '2026-12-05' },
  ];
  const s = hiringSummary(rows);
  assert.equal(s.total, 4);
  assert.deepEqual(s.status, { Accepted: 2, Rejected: 1, Pending: 1 });
  assert.equal(s.acceptedPct, 50);
  assert.equal(s.rejectedPct, 25);
  assert.equal(s.pendingPct, 25);
  assert.equal(s.decidedAcceptancePct, 66.7); // 2 of the 3 decided
  assert.deepEqual(s.sources.website, { count: 3, pct: 75, accepted: 1, acceptancePct: 33.3 });
  assert.deepEqual(s.sources.headhunted, { count: 1, pct: 25, accepted: 1, acceptancePct: 100 });
  assert.equal(s.avgCurrentSalary, 12667);
  assert.equal(s.avgExpectedSalary, 17333);
  assert.equal(s.avgRaisePct, 35); // average of +40% and +30%, rows with both salaries only
  assert.deepEqual(s.departments[0], { department: 'Sales', count: 2, accepted: 1, pct: 50 });
  assert.deepEqual(s.departments.find((d) => d.department === 'Not set'), { department: 'Not set', count: 1, accepted: 1, pct: 25 });
  assert.deepEqual(s.months, [{ month: '2026-11', count: 2, accepted: 1 }, { month: '2026-12', count: 2, accepted: 1 }]);
});

test('an empty sheet gives zeros, not NaN', () => {
  const s = hiringSummary([]);
  assert.equal(s.total, 0);
  assert.equal(s.acceptedPct, 0);
  assert.equal(s.avgCurrentSalary, null);
  assert.equal(s.decidedAcceptancePct, null);
  assert.deepEqual(s.months, []);
});
