/**
 * Scorecard items that Soul OS can measure from its own data.
 * A department head still sees and can overwrite every suggested number.
 *
 * Definitions (Cairo dates; "new bookings" = created in the week, not cancelled,
 * not owner stays):
 *  platform_value         value of new bookings from Airbnb, Booking.com and the website
 *  platform_share         platform_value ÷ value of all new bookings (0–1)
 *  sales_value            value of new bookings from every other channel (sales, brokers, direct)
 *  broker_bookings        new bookings with source "Broker" or a broker name
 *  repeat_guest_bookings  new bookings whose guest phone appears on an earlier booking
 *  channel_recorded       share of new bookings with a real channel recorded (0–1)
 *  double_bookings        overlapping non-cancelled stays on one unit, counted in the week the later one was created
 *  unpaid_checkins        guests whose check-in fell in the week (up to today) with the booking not fully paid
 *  occupancy_gouna / _sokhna  guest nights booked in the 30 days after the week's Thursday ÷
 *                         (published rental units in the area × 30 − owner-stay nights) (0–1)
 */
const { normalizeBookingSource, channelReportBucket } = require('./bookingSources');
const { addDays, weekStart } = require('./kpiScorecard');
const { EXTRA_SOURCES, EXTRA_RULES, computeExtraValues } = require('./kpiScorecardAutoExtra');

const AUTO_SOURCES = {
  platform_value: 'Value of new bookings from Airbnb, Booking.com and the website',
  platform_share: 'Share of new booking value from Airbnb, Booking.com and the website',
  sales_value: 'Value of new bookings from sales, brokers and direct channels',
  broker_bookings: 'New bookings from brokers',
  repeat_guest_bookings: 'New bookings from returning guests (same phone number)',
  channel_recorded: 'Share of new bookings with the channel recorded',
  double_bookings: 'Overlapping bookings on the same unit',
  unpaid_checkins: 'Guests checked in without the booking fully paid',
  occupancy_gouna: 'El Gouna: next 30 days booked',
  occupancy_sokhna: 'Ain Sokhna: next 30 days booked',
  ...EXTRA_SOURCES,
};

const RULES = [
  { scorecard: /^reservations$/i, item: /^نصيب المنصات والموقع/, source: 'platform_share' },
  { scorecard: /^reservations$/i, item: /^قيمة الحجوزات الجديدة من المنصات والموقع/, source: 'platform_value' },
  { scorecard: /^reservations$/i, item: /^إشغال.*الجونة/, source: 'occupancy_gouna' },
  { scorecard: /^reservations$/i, item: /^إشغال.*السخنة/, source: 'occupancy_sokhna' },
  { scorecard: /^reservations$/i, item: /^حجز مزدوج/, source: 'double_bookings' },
  { scorecard: /^reservations$/i, item: /^حجوزات متسجل عليها القناة \(/, source: 'channel_recorded' },
  { scorecard: /^sales$/i, item: /^حجوزات جاية من بروكرز/, source: 'broker_bookings' },
  { scorecard: /^sales$/i, item: /^قيمة الحجوزات الجديدة من المبيعات/, source: 'sales_value' },
  { scorecard: /^sales$/i, item: /^حجوزات من عملاء متكررين/, source: 'repeat_guest_bookings' },
  { scorecard: /^finance$/i, item: /^ضيوف دخلوا من غير ما يدفعوا/, source: 'unpaid_checkins' },
  { scorecard: /^technology$/i, item: /^حجز مزدوج/, source: 'double_bookings' },
  ...EXTRA_RULES,
];

// Items were written in Arabic and translated (kpiScorecardEnglish.json); an English
// label is matched through the Arabic text it was translated from.
const ARABIC_OF = new Map(Object.entries(require('./kpiScorecardEnglish.json')).map(([ar, en]) => [en, ar]).reverse());

function ruleFor(title, label) {
  const rule = RULES.find((r) => r.scorecard.test(title) && r.item.test(label));
  return rule ? rule.source : null;
}

/** Which auto source (if any) an imported item gets. */
function detectAutoSource(scorecardTitle, itemLabel) {
  const title = String(scorecardTitle || '').trim();
  const label = String(itemLabel || '').trim();
  const found = ruleFor(title, label);
  if (found || !ARABIC_OF.has(label)) return found;
  return ruleFor(title, ARABIC_OF.get(label));
}

const NOT_A_CHANNEL = new Set(['Manual', 'Excel']);

function isOwnerStay(row) {
  return Number(row.is_owner_reservation) === 1 || String(row.booking_source || '').trim().toLowerCase() === 'owner';
}

/** Totals for the week's new bookings (rows: booking_source, booking_id, broker_name, total_amount, is_owner_reservation, is_repeat). */
function summarizeNewBookings(rows) {
  let all = 0;
  let platform = 0;
  let sales = 0;
  let count = 0;
  let recorded = 0;
  let brokers = 0;
  let repeat = 0;
  for (const row of rows) {
    if (isOwnerStay(row)) continue;
    const amount = Number(row.total_amount) || 0;
    const hasBookingId = Boolean(row.booking_id);
    const bucket = channelReportBucket(row.booking_source, { hasBookingId });
    const source = normalizeBookingSource(row.booking_source, { hasBookingId });
    count += 1;
    all += amount;
    if (bucket === 'Airbnb' || bucket === 'Booking.com' || bucket === 'Website') platform += amount;
    else sales += amount;
    if (source && !NOT_A_CHANNEL.has(source)) recorded += 1;
    if (source === 'Broker' || String(row.broker_name || '').trim()) brokers += 1;
    if (row.is_repeat) repeat += 1;
  }
  return {
    platform_value: Math.round(platform),
    platform_share: all > 0 ? platform / all : null,
    sales_value: Math.round(sales),
    broker_bookings: brokers,
    repeat_guest_bookings: repeat,
    channel_recorded: count > 0 ? recorded / count : null,
  };
}

const NEW_BOOKING_KEYS = ['platform_value', 'platform_share', 'sales_value', 'broker_bookings', 'repeat_guest_bookings', 'channel_recorded'];
const CAIRO_DAY = `(r.created_at AT TIME ZONE 'Africa/Cairo')::date`;

async function newBookingRows(query, from, to) {
  const { rows } = await query(
    `SELECT r.booking_source, r.booking_id, r.broker_name, r.total_amount, r.is_owner_reservation,
            EXISTS (
              SELECT 1 FROM reservations p
              WHERE p.id <> r.id AND p.status <> 'cancelled' AND p.created_at < r.created_at
                AND length(regexp_replace(COALESCE(r.guest_phone, ''), '\\D', '', 'g')) >= 8
                AND right(regexp_replace(COALESCE(p.guest_phone, ''), '\\D', '', 'g'), 10)
                  = right(regexp_replace(COALESCE(r.guest_phone, ''), '\\D', '', 'g'), 10)
            ) AS is_repeat
     FROM reservations r
     WHERE r.status <> 'cancelled' AND ${CAIRO_DAY} >= $1::date AND ${CAIRO_DAY} < $2::date`,
    [from, to]
  );
  return rows;
}

async function doubleBookings(query, from, to) {
  const { rows } = await query(
    `SELECT COUNT(*)::int AS n
     FROM reservations a
     JOIN reservations b ON b.unit_id = a.unit_id AND b.id > a.id
     WHERE a.status <> 'cancelled' AND b.status <> 'cancelled'
       AND a.check_in::date < b.check_out::date AND b.check_in::date < a.check_out::date
       AND (GREATEST(a.created_at, b.created_at) AT TIME ZONE 'Africa/Cairo')::date >= $1::date
       AND (GREATEST(a.created_at, b.created_at) AT TIME ZONE 'Africa/Cairo')::date < $2::date`,
    [from, to]
  );
  return rows[0].n;
}

async function unpaidCheckins(query, from, to, today) {
  const { rows } = await query(
    `SELECT COUNT(*)::int AS n
     FROM reservations r
     WHERE r.status <> 'cancelled'
       AND COALESCE(r.is_owner_reservation, 0)::int <> 1
       AND lower(trim(COALESCE(r.booking_source, ''))) <> 'owner'
       AND r.check_in::date >= $1::date AND r.check_in::date < $2::date AND r.check_in::date <= $3::date
       AND COALESCE(r.total_amount, 0) > 0
       AND COALESCE(r.amount_paid, 0) < COALESCE(r.total_amount, 0) - 1
       AND COALESCE(r.payment_status, '') <> 'paid'`,
    [from, to, today]
  );
  return rows[0].n;
}

const AREAS = {
  occupancy_gouna: `(u.area ILIKE '%gouna%' OR u.compound ILIKE '%gouna%')`,
  occupancy_sokhna: `(u.area ILIKE '%sokhna%' OR u.area ILIKE '%galala%' OR u.compound ILIKE '%galala%')`,
};

async function occupancy(query, areaSql, asOf) {
  const windowStart = addDays(asOf, 1);
  const windowEnd = addDays(asOf, 31); // exclusive: 30 nights
  const { rows } = await query(
    `WITH area_units AS (
       SELECT u.id FROM units u
       WHERE u.status = 'published' AND u.listing_type = 'rent' AND ${areaSql}
     ), nights AS (
       SELECT (COALESCE(r.is_owner_reservation, 0)::int = 1 OR lower(trim(COALESCE(r.booking_source, ''))) = 'owner') AS owner_stay,
              GREATEST(0, LEAST(r.check_out::date, $2::date) - GREATEST(r.check_in::date, $1::date)) AS n
       FROM reservations r JOIN area_units au ON au.id = r.unit_id
       WHERE r.status <> 'cancelled' AND r.check_in::date < $2::date AND r.check_out::date > $1::date
     )
     SELECT (SELECT COUNT(*)::int FROM area_units) AS units,
            COALESCE(SUM(n) FILTER (WHERE NOT owner_stay), 0)::int AS booked,
            COALESCE(SUM(n) FILTER (WHERE owner_stay), 0)::int AS owner_nights
     FROM nights`,
    [windowStart, windowEnd]
  );
  const { units, booked, owner_nights: ownerNights } = rows[0];
  const available = units * 30 - ownerNights;
  return available > 0 ? booked / available : null;
}

/**
 * Suggested numbers for one week.
 * @returns Map source → number | null (null = no data to judge, left for the head to enter)
 */
async function computeAutoValues(query, sources, { startsOn, week, today }) {
  const wanted = new Set(sources.filter((s) => AUTO_SOURCES[s]));
  const out = new Map();
  if (!wanted.size) return out;
  const from = weekStart(startsOn, week);
  const to = addDays(from, 7);
  if (from > today) return out; // the week has not started

  if (NEW_BOOKING_KEYS.some((k) => wanted.has(k))) {
    const summary = summarizeNewBookings(await newBookingRows(query, from, to));
    for (const k of NEW_BOOKING_KEYS) if (wanted.has(k)) out.set(k, summary[k]);
  }
  if (wanted.has('double_bookings')) out.set('double_bookings', await doubleBookings(query, from, to));
  if (wanted.has('unpaid_checkins')) out.set('unpaid_checkins', await unpaidCheckins(query, from, to, today));
  const thursday = addDays(from, 4);
  const asOf = thursday < today ? thursday : today;
  for (const key of Object.keys(AREAS)) {
    if (wanted.has(key)) out.set(key, await occupancy(query, AREAS[key], asOf));
  }
  await computeExtraValues(query, wanted, { startsOn, week, today }, out);
  return out;
}

module.exports = { AUTO_SOURCES, detectAutoSource, summarizeNewBookings, computeAutoValues };
