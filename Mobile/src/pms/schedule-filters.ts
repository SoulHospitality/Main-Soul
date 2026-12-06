/**
 * Schedule filters, the same choices as the website PMS schedule (Client/src/admin/pages/Schedule.jsx
 * filteredUnits). They only narrow what the screen shows; the server still decides what each user may see.
 */

export type StayKind = '' | 'hold' | 'owner' | 'sales' | 'checkin_tomorrow' | 'checkout_tomorrow' | 'past';

export interface ScheduleFilters {
  project: string;
  bedrooms: string; // '' any, '1'…'4', '5' means 5 or more
  kind: StayKind;
  availableOnly: boolean;
  priceMin: string;
  priceMax: string;
}

export const EMPTY_FILTERS: ScheduleFilters = { project: '', bedrooms: '', kind: '', availableOnly: false, priceMin: '', priceMax: '' };

export const STAY_KINDS: { key: StayKind; label: string }[] = [
  { key: '', label: 'All stays' },
  { key: 'hold', label: 'Holds' },
  { key: 'owner', label: 'Owner stays' },
  { key: 'sales', label: 'Guest / sales' },
  { key: 'checkin_tomorrow', label: 'Check-in tomorrow' },
  { key: 'checkout_tomorrow', label: 'Check-out tomorrow' },
  { key: 'past', label: 'Past stays' },
];

export interface FilterUnit {
  id: string;
  project?: string | null;
  compound?: string | null;
  beds?: number | null;
}
export interface FilterStay {
  unit_id: string;
  check_in: string;
  check_out: string;
  status?: string | null;
  is_hold?: number | boolean | null;
  is_owner_reservation?: boolean | null;
}

export function activeFilterCount(f: ScheduleFilters): number {
  return [f.project, f.bedrooms, f.kind, f.availableOnly ? '1' : '', f.priceMin || f.priceMax].filter(Boolean).length;
}

const d10 = (s: string) => s.slice(0, 10);
const isHold = (s: FilterStay) => !!s.is_hold || s.status === 'hold' || s.status === 'held';

/**
 * Units to show. `from`/`to` bound the days on screen (to is exclusive); `prices` maps "unitId|date" to the
 * nightly price; `blocked` holds "unitId|date" for nights closed without a stay (owner/manual blocks).
 */
export function filterScheduleUnits<U extends FilterUnit>(
  units: U[],
  stays: FilterStay[],
  f: ScheduleFilters,
  ctx: { from: string; to: string; today: string; tomorrow: string; prices: Map<string, number>; blocked?: Set<string> },
): U[] {
  const min = f.priceMin.trim() !== '' ? Number(f.priceMin) : null;
  const max = f.priceMax.trim() !== '' ? Number(f.priceMax) : null;
  const project = f.project.trim().toLowerCase();
  return units.filter((u) => {
    if (project && ![u.project, u.compound].some((p) => String(p ?? '').trim().toLowerCase() === project)) return false;
    if (f.bedrooms) {
      const want = Number(f.bedrooms);
      const beds = Number(u.beds ?? 0);
      if (want >= 5 ? beds < 5 : beds !== want) return false;
    }
    const mine = stays.filter((s) => s.unit_id === u.id && s.status !== 'cancelled');
    const inView = (s: FilterStay) => d10(s.check_in) < ctx.to && d10(s.check_out) > ctx.from;

    if (min !== null || max !== null) {
      const prices: number[] = [];
      for (const [key, p] of ctx.prices) {
        const [id, date] = key.split('|');
        if (id === u.id && date! >= ctx.from && date! < ctx.to && p > 0) prices.push(p);
      }
      if (!prices.length) return false;
      if (min !== null && Math.max(...prices) < min) return false;
      if (max !== null && Math.min(...prices) > max) return false;
    }

    if (f.availableOnly) {
      if (mine.some(inView)) return false;
      if (ctx.blocked) for (const key of ctx.blocked) if (key.startsWith(`${u.id}|`) && key.slice(-10) >= ctx.from && key.slice(-10) < ctx.to) return false;
    }

    switch (f.kind) {
      case 'hold':
        return mine.some((s) => isHold(s) && inView(s));
      case 'owner':
        return mine.some((s) => s.is_owner_reservation && !isHold(s) && inView(s));
      case 'sales':
        return mine.some((s) => !s.is_owner_reservation && !isHold(s) && inView(s));
      case 'checkin_tomorrow':
        return mine.some((s) => !isHold(s) && d10(s.check_in) === ctx.tomorrow);
      case 'checkout_tomorrow':
        return mine.some((s) => !isHold(s) && d10(s.check_out) === ctx.tomorrow);
      case 'past':
        return mine.some((s) => !isHold(s) && d10(s.check_out) <= ctx.today);
      default:
        return true;
    }
  });
}
