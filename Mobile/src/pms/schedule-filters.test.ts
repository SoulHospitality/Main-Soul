import { activeFilterCount, EMPTY_FILTERS, filterScheduleUnits, type ScheduleFilters } from './schedule-filters';

const units = [
  { id: 'a', project: 'Gaia', beds: 2 },
  { id: 'b', project: 'IL Monte Galala', beds: 3 },
  { id: 'c', compound: 'Gaia', beds: 5 },
];
const stays = [
  { unit_id: 'a', check_in: '2027-01-10', check_out: '2027-01-13', status: 'confirmed' },
  { unit_id: 'b', check_in: '2027-01-02', check_out: '2027-01-05', status: 'hold', is_hold: 1 },
  { unit_id: 'c', check_in: '2026-12-28', check_out: '2027-01-02', status: 'confirmed', is_owner_reservation: true },
];
const ctx = {
  from: '2027-01-01',
  to: '2027-02-01',
  today: '2027-01-01',
  tomorrow: '2027-01-02',
  prices: new Map([
    ['a|2027-01-20', 4000],
    ['b|2027-01-20', 9000],
  ]),
};
const ids = (f: Partial<ScheduleFilters>, extra: Partial<typeof ctx> & { blocked?: Set<string> } = {}) =>
  filterScheduleUnits(units, stays, { ...EMPTY_FILTERS, ...f }, { ...ctx, ...extra }).map((u) => u.id);

describe('schedule filters', () => {
  it('shows every unit with no filter', () => {
    expect(ids({})).toEqual(['a', 'b', 'c']);
    expect(activeFilterCount(EMPTY_FILTERS)).toBe(0);
  });
  it('filters by project (project or compound) and bedrooms', () => {
    expect(ids({ project: 'gaia' })).toEqual(['a', 'c']);
    expect(ids({ bedrooms: '3' })).toEqual(['b']);
    expect(ids({ bedrooms: '5' })).toEqual(['c']);
  });
  it('filters by kind of stay', () => {
    expect(ids({ kind: 'hold' })).toEqual(['b']);
    expect(ids({ kind: 'owner' })).toEqual(['c']);
    expect(ids({ kind: 'sales' })).toEqual(['a']);
    expect(ids({ kind: 'checkout_tomorrow' })).toEqual(['c']);
  });
  it('available only drops units with a stay or a blocked night on screen', () => {
    expect(ids({ availableOnly: true })).toEqual([]);
    expect(ids({ availableOnly: true }, { from: '2027-01-14', blocked: new Set(['b|2027-01-20']) })).toEqual(['a', 'c']);
  });
  it('filters by nightly price range', () => {
    expect(ids({ priceMax: '5000' })).toEqual(['a']);
    expect(ids({ priceMin: '5000' })).toEqual(['b']);
    expect(activeFilterCount({ ...EMPTY_FILTERS, priceMin: '5000', kind: 'hold' })).toBe(2);
  });
});
