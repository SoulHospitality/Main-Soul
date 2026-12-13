const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { parseHireDate } = require('./hireDate');

const today = new Date('2026-12-13T10:00:00Z');

describe('parseHireDate', () => {
  it('accepts a plain YYYY-MM-DD date', () => {
    assert.equal(parseHireDate('2025-03-01', { today }), '2025-03-01');
    assert.equal(parseHireDate(' 2026-12-13 ', { today }), '2026-12-13');
  });

  it('treats empty as no date', () => {
    assert.equal(parseHireDate('', { today }), null);
    assert.equal(parseHireDate(null, { today }), null);
    assert.equal(parseHireDate(undefined, { today }), null);
  });

  it('requires it when asked', () => {
    assert.throws(() => parseHireDate('', { today, required: true }), /Hiring date is required/);
  });

  it('rejects a bad or impossible date', () => {
    assert.throws(() => parseHireDate('13/12/2026', { today }), /valid hiring date/);
    assert.throws(() => parseHireDate('2026-02-30', { today }), /valid hiring date/);
    assert.throws(() => parseHireDate('abc', { today }), /valid hiring date/);
  });

  it('allows a start up to a year ahead, not further, and nothing before 1990', () => {
    assert.equal(parseHireDate('2027-06-01', { today }), '2027-06-01');
    assert.throws(() => parseHireDate('2028-01-01', { today }), /more than a year ahead/);
    assert.throws(() => parseHireDate('1989-12-31', { today }), /valid hiring date/);
  });

  it('errors carry status 400', () => {
    try {
      parseHireDate('nope', { today });
      assert.fail('should throw');
    } catch (e) {
      assert.equal(e.status, 400);
    }
  });
});
