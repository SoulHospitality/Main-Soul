import { DASHBOARD_PRESETS, periodLabel, presetRange } from '@pms/dashboardPeriods';

describe('dashboard periods (CEO filter)', () => {
  const today = '2026-03-15';

  it('this month sends no dates (the server default)', () => {
    expect(presetRange('this_month', today)).toBeNull();
  });

  it('last month is the whole previous calendar month, across a year end too', () => {
    expect(presetRange('last_month', today)).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(presetRange('last_month', '2026-01-10')).toEqual({ from: '2025-12-01', to: '2025-12-31' });
  });

  it('last 30 days and this year end today', () => {
    expect(presetRange('last_30', today)).toEqual({ from: '2026-02-14', to: today });
    expect(presetRange('this_year', today)).toEqual({ from: '2026-01-01', to: today });
  });

  it('lists the five presets and labels a period', () => {
    expect(DASHBOARD_PRESETS.map((p) => p.key)).toEqual(['this_month', 'last_month', 'last_30', 'this_year', 'custom']);
    expect(periodLabel('2026-02-01', '2026-02-28')).toBe('1 Feb – 28 Feb 2026');
    expect(periodLabel('2025-12-01', '2026-01-31')).toBe('1 Dec 2025 – 31 Jan 2026');
  });
});
