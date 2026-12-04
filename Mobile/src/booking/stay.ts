/**
 * Calendar maths for choosing a stay. These checks only guide the guest; the server quote decides availability
 * and price, and the booking is re-checked by the server again.
 */
const pad = (n: number) => String(n).padStart(2, '0');

const toUtc = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y!, m! - 1, d!);
};

export const isoOf = (ms: number) => {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};

export const addDays = (iso: string, days: number) => isoOf(toUtc(iso) + days * 86_400_000);

export const nightsBetween = (checkin: string, checkout: string) => Math.round((toUtc(checkout) - toUtc(checkin)) / 86_400_000);

/** Today in Cairo, where all the homes are. */
/** A night's price in a calendar cell, like the website picker: 950 → "950", 8000 → "8k", 8500 → "8.5k". */
export function compactPrice(amount: number): string {
  const n = Math.round(amount);
  if (n >= 1000) return `${(n / 1000).toFixed(n % 1000 === 0 ? 0 : 1)}k`;
  return String(n);
}

export function todayInCairo(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export type StayProblem = 'pick' | 'minNights' | 'blocked' | null;

export function stayProblem({
  checkin,
  checkout,
  minNights,
  blocked,
  today,
}: {
  checkin: string | null;
  checkout: string | null;
  minNights: number;
  blocked: Set<string>;
  today: string;
}): StayProblem {
  if (!checkin || !checkout || checkout <= checkin || checkin < today) return 'pick';
  const nights = nightsBetween(checkin, checkout);
  if (nights < Math.max(1, minNights)) return 'minNights';
  // Nights are checkin … checkout−1; the checkout morning itself may be another stay's arrival.
  for (let i = 0; i < nights; i++) if (blocked.has(addDays(checkin, i))) return 'blocked';
  return null;
}

/** Days of a month (1-based month) in weeks starting Saturday, with null for leading blanks. */
export function monthGrid(year: number, month: number): (string | null)[] {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const lead = (first.getUTCDay() + 1) % 7; // Saturday → 0
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let d = 1; d <= days; d++) cells.push(`${year}-${pad(month)}-${pad(d)}`);
  return cells;
}
