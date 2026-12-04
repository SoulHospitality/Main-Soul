import { addDays, compactPrice, monthGrid, nightsBetween, stayProblem } from './stay';

describe('stay helpers (UX only; the server quote is the authority)', () => {
  it('shows nightly prices the way the website calendar does', () => {
    expect(compactPrice(950)).toBe('950');
    expect(compactPrice(8000)).toBe('8k');
    expect(compactPrice(8500)).toBe('8.5k');
    expect(compactPrice(12345)).toBe('12.3k');
  });


  it('counts nights and adds days across months', () => {
    expect(nightsBetween('2027-01-30', '2027-02-02')).toBe(3);
    expect(addDays('2027-02-27', 2)).toBe('2027-03-01');
  });

  it('flags a missing or reversed range', () => {
    expect(stayProblem({ checkin: null, checkout: null, minNights: 1, blocked: new Set(), today: '2027-01-01' })).toBe('pick');
    expect(stayProblem({ checkin: '2027-01-10', checkout: '2027-01-10', minNights: 1, blocked: new Set(), today: '2027-01-01' })).toBe('pick');
  });

  it('refuses past dates', () => {
    expect(stayProblem({ checkin: '2026-12-31', checkout: '2027-01-03', minNights: 1, blocked: new Set(), today: '2027-01-01' })).toBe('pick');
  });

  it('enforces the minimum stay', () => {
    expect(stayProblem({ checkin: '2027-01-10', checkout: '2027-01-12', minNights: 3, blocked: new Set(), today: '2027-01-01' })).toBe('minNights');
  });

  it('refuses a range with a taken night, but a taken checkout morning is fine', () => {
    const blocked = new Set(['2027-01-12', '2027-01-20']);
    expect(stayProblem({ checkin: '2027-01-10', checkout: '2027-01-14', minNights: 1, blocked, today: '2027-01-01' })).toBe('blocked');
    expect(stayProblem({ checkin: '2027-01-17', checkout: '2027-01-20', minNights: 1, blocked, today: '2027-01-01' })).toBeNull();
  });

  it('lays out a month starting on Saturday with leading blanks', () => {
    const grid = monthGrid(2027, 1); // January 2027 starts on a Friday
    expect(grid.slice(0, 7)).toEqual([null, null, null, null, null, null, '2027-01-01']);
    expect(grid.filter(Boolean)).toHaveLength(31);
  });
});
