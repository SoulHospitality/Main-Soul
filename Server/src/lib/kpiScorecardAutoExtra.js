/**
 * More scorecard items Soul OS measures from its own data (phase 1 of the automated checklists).
 *
 * Rules shared by every source:
 *  - Weeks are Cairo dates, Sunday to Saturday ([from, to) below).
 *  - A source that depends on a Soul OS feature returns null while that feature has never been
 *    used (its table is empty), so the department types the number instead of getting a false 0.
 *  - A share with nothing to divide by (no bookings, no complaints, …) is null, not 0 or 100%.
 *  - "Units signed" means units an employee added to Soul OS (units.created_by_staff), the same
 *    rule as the personal "Unit acquisitions" KPI, so the two always agree.
 */
const { addDays, weekStart } = require('./kpiScorecard');

const EXTRA_SOURCES = {
  owner_leads: 'New owner leads added to Soul OS',
  units_signed_galala: 'Galala: units added in the week',
  units_signed_galala_total: 'Galala: units added since week 1',
  units_signed_new_cairo: 'New Cairo: units added in the week',
  units_signed_new_cairo_total: 'New Cairo: units added since week 1',
  units_signed_gouna: 'El Gouna: units added in the week',
  units_signed_gouna_total: 'El Gouna: units added since week 1',
  units_signed_north_coast: 'North Coast: units added in the week',
  units_signed_north_coast_total: 'North Coast: units added since week 1',
  owner_complaints_48h: 'Owner messages opened in the week and resolved within 48 hours (share)',
  owner_complaints_48h_north_coast: 'North Coast owner messages resolved within 48 hours (share)',
  owner_complaints_48h_sokhna_gouna: 'Sokhna, Gouna and Cairo owner messages resolved within 48 hours (share)',
  units_approved_north_coast: 'North Coast: unit inspections approved in the week',
  units_approved_sokhna_gouna: 'Sokhna, Gouna and Cairo: unit inspections approved in the week',
  unapproved_checkins_north_coast: 'North Coast: guests checked in to a unit whose inspection is not approved',
  unapproved_checkins_sokhna_gouna: 'Sokhna, Gouna and Cairo: guests checked in to a unit whose inspection is not approved',
  guest_rating_north_coast: 'North Coast: average guest rating given in the week (out of 5)',
  guest_rating_sokhna_gouna: 'Sokhna, Gouna and Cairo: average guest rating given in the week (out of 5)',
  guest_overdue_share: 'Guest balances still unpaid after check-out ÷ value of those stays (last 90 days)',
  deposits_refunded_7d: 'Security deposits refunded within 7 days of check-out (share)',
  cash_forecast_updated: 'Cash forecast updated in the week (1 = yes)',
  checklists_on_time: 'Department checklists complete by Thursday 5 PM (share of all checklists)',
  sample_checks: 'Numbers HR checked against their source',
  wrong_numbers: 'Numbers HR found different from their source',
  cvs_screened: 'Job applications accepted or rejected by HR in the week',
  candidate_source_recorded: 'New job applications with their source recorded (share)',
  guest_inquiries_ads: 'New inbox chats that came from an ad',
  first_reply_minutes: 'Median first reply time in the inbox, in working minutes',
  whatsapp_reply_5min: 'WhatsApp chats first answered within 5 working minutes (share)',
  new_listings_north_coast: 'North Coast units linked to a booking channel in the week',
  new_listings: 'Units linked to a booking channel in the week',
  active_brokers: 'Brokers with a booking in the 30 days to the end of the week',
  bookings_without_deposit: 'New bookings older than 24 hours with less than 50% paid',
  channel_and_broker_recorded: 'New bookings with the channel recorded, and the broker name for broker bookings (share)',
};

const EXTRA_RULES = [
  { scorecard: /^acquisition$/i, item: /^استفسارات ملاك جديدة/, source: 'owner_leads' },
  { scorecard: /^acquisition$/i, item: /^المونت جلالة: وحدات اتوقعت/, source: 'units_signed_galala' },
  { scorecard: /^acquisition$/i, item: /^المونت جلالة: إجمالي الموقع/, source: 'units_signed_galala_total' },
  { scorecard: /^acquisition$/i, item: /^القاهرة الجديدة: وحدات اتوقعت/, source: 'units_signed_new_cairo' },
  { scorecard: /^acquisition$/i, item: /^القاهرة الجديدة: إجمالي الموقع/, source: 'units_signed_new_cairo_total' },
  { scorecard: /^acquisition$/i, item: /^الجونة: وحدات اتوقعت/, source: 'units_signed_gouna' },
  { scorecard: /^acquisition$/i, item: /^الجونة: إجمالي الموقع/, source: 'units_signed_gouna_total' },
  { scorecard: /^acquisition$/i, item: /^الساحل: وحدات اتوقعت/, source: 'units_signed_north_coast' },
  { scorecard: /^acquisition$/i, item: /^الساحل: إجمالي الموقع/, source: 'units_signed_north_coast_total' },
  { scorecard: /^acquisition$/i, item: /^شكاوى ملاك اتقفلت خلال 48 ساعة/, source: 'owner_complaints_48h' },
  { scorecard: /north coast/i, item: /^شكاوى ملاك اتقفلت خلال 48 ساعة/, source: 'owner_complaints_48h_north_coast' },
  { scorecard: /sokhna/i, item: /^شكاوى ملاك اتقفلت خلال 48 ساعة/, source: 'owner_complaints_48h_sokhna_gouna' },
  { scorecard: /north coast/i, item: /^وحدات جديدة اتعاينت واتعتمدت/, source: 'units_approved_north_coast' },
  { scorecard: /sokhna/i, item: /^وحدات جديدة اتعاينت واتعتمدت/, source: 'units_approved_sokhna_gouna' },
  { scorecard: /north coast/i, item: /^وحدات اتشغلت من غير اعتماد/, source: 'unapproved_checkins_north_coast' },
  { scorecard: /sokhna/i, item: /^وحدات اتشغلت من غير اعتماد/, source: 'unapproved_checkins_sokhna_gouna' },
  { scorecard: /north coast/i, item: /^متوسط تقييم الضيوف/, source: 'guest_rating_north_coast' },
  { scorecard: /sokhna/i, item: /^متوسط تقييم الضيوف/, source: 'guest_rating_sokhna_gouna' },
  { scorecard: /^finance$/i, item: /^مستحقات ضيوف متأخرة بعد الخروج/, source: 'guest_overdue_share' },
  { scorecard: /^finance$/i, item: /^تأمينات الضيوف اللي رجعت خلال 7 أيام/, source: 'deposits_refunded_7d' },
  { scorecard: /^finance$/i, item: /^توقع الكاش لـ 13 أسبوع اتحدث/, source: 'cash_forecast_updated' },
  { scorecard: /head of hr/i, item: /^إدارات سلمت قائمتها كاملة/, source: 'checklists_on_time' },
  { scorecard: /head of hr/i, item: /^بنود اتراجعت على مصدرها/, source: 'sample_checks' },
  { scorecard: /head of hr/i, item: /^أرقام مكتوبة غلط في القوائم/, source: 'wrong_numbers' },
  { scorecard: /talent acquisition/i, item: /^مرشحين اتعمل لهم فرز/, source: 'cvs_screened' },
  { scorecard: /talent acquisition/i, item: /^مصدر كل مرشح متسجل/, source: 'candidate_source_recorded' },
  { scorecard: /^marketing/i, item: /^استفسارات ضيوف من الإعلانات/, source: 'guest_inquiries_ads' },
  { scorecard: /^reservations$/i, item: /^متوسط وقت أول رد/, source: 'first_reply_minutes' },
  { scorecard: /^reservations$/i, item: /^إعلانات جديدة اتنشرت \(وحدات الساحل/, source: 'new_listings_north_coast' },
  { scorecard: /^sales$/i, item: /^رد على استفسارات التليفون وواتساب خلال 5 دقايق/, source: 'whatsapp_reply_5min' },
  { scorecard: /^sales$/i, item: /^بروكرز نشطين/, source: 'active_brokers' },
  { scorecard: /^sales$/i, item: /^حجوزات اتأكدت من غير عربون/, source: 'bookings_without_deposit' },
  { scorecard: /^sales$/i, item: /^حجوزات متسجل عليها القناة واسم البروكر/, source: 'channel_and_broker_recorded' },
  { scorecard: /^technology$/i, item: /^وحدات جديدة اتعملها إعلان وربط/, source: 'new_listings' },
];

/* ───────────── areas ───────────── */

// All the place names of a unit, plus the destination of its project in the catalogue.
const UNIT_PLACE = `lower(concat_ws(' ', u.area, u.city, u.project, u.compound,
  (SELECT string_agg(lp.destination, ' ') FROM location_projects lp
   WHERE lower(lp.name) IN (lower(COALESCE(u.project, '')), lower(COALESCE(u.compound, ''))))))`;

const AREA_PATTERN = {
  galala: 'galala|جلالة',
  new_cairo: 'new cairo|fifth settlement|tagamo|التجمع|القاهرة الجديدة',
  gouna: 'gouna|الجونة',
  north_coast: 'north coast|sahel|الساحل',
  sokhna_gouna: 'sokhna|galala|gouna|cairo|السخنة|جلالة|الجونة|القاهرة',
};

/** SQL condition: unit u is in the area. North Coast wins when a unit's text names both. */
function inArea(area) {
  if (area === 'sokhna_gouna') {
    return `(${UNIT_PLACE} ~ '${AREA_PATTERN.sokhna_gouna}' AND NOT ${UNIT_PLACE} ~ '${AREA_PATTERN.north_coast}')`;
  }
  return `${UNIT_PLACE} ~ '${AREA_PATTERN[area]}'`;
}

const CAIRO = (col) => `(${col} AT TIME ZONE 'Africa/Cairo')::date`;
// Epoch milliseconds of Cairo midnight at the start of a date (the inbox stores times in ms).
const CAIRO_MS = (param) => `(extract(epoch FROM (${param}::date::timestamp AT TIME ZONE 'Africa/Cairo')) * 1000)::bigint`;

const share = (part, whole) => (Number(whole) > 0 ? Number(part) / Number(whole) : null);

/* ───────────── sources ───────────── */

async function tableUsed(query, table) {
  const { rows } = await query(`SELECT EXISTS (SELECT 1 FROM ${table}) AS used`);
  return rows[0].used;
}

async function ownerLeads(query, from, to) {
  if (!(await tableUsed(query, 'acquisition_leads'))) return null;
  const { rows } = await query(
    `SELECT COUNT(*)::int AS n FROM acquisition_leads WHERE ${CAIRO('created_at')} >= $1 AND ${CAIRO('created_at')} < $2`,
    [from, to]
  );
  return rows[0].n;
}

async function unitsSigned(query, area, from, to) {
  const { rows } = await query(
    `SELECT COUNT(*)::int AS n FROM units u
     WHERE u.created_by_staff IS NOT NULL AND COALESCE(u.listing_type, 'rent') = 'rent'
       AND ${CAIRO('u.created_at')} >= $1 AND ${CAIRO('u.created_at')} < $2 AND ${inArea(area)}`,
    [from, to]
  );
  return rows[0].n;
}

async function ownerComplaints48h(query, area, from, to) {
  if (!(await tableUsed(query, 'owner_comment_threads'))) return null;
  const { rows } = await query(
    `SELECT COUNT(*)::int AS opened,
            COUNT(*) FILTER (WHERE t.resolved_at IS NOT NULL AND t.resolved_at <= t.created_at + interval '48 hours')::int AS fast
     FROM owner_comment_threads t
     LEFT JOIN units u ON u.id = t.unit_id
     WHERE ${CAIRO('t.created_at')} >= $1 AND ${CAIRO('t.created_at')} < $2
       ${area ? `AND u.id IS NOT NULL AND ${inArea(area)}` : ''}`,
    [from, to]
  );
  return share(rows[0].fast, rows[0].opened);
}

async function unitsApproved(query, area, from, to) {
  if (!(await tableUsed(query, 'unit_inspections'))) return null;
  const { rows } = await query(
    `SELECT COUNT(DISTINCT i.unit_id)::int AS n
     FROM unit_inspections i JOIN units u ON u.id = i.unit_id
     WHERE i.checklist_approved_at IS NOT NULL
       AND ${CAIRO('i.checklist_approved_at')} >= $1 AND ${CAIRO('i.checklist_approved_at')} < $2 AND ${inArea(area)}`,
    [from, to]
  );
  return rows[0].n;
}

// Only units that have an inspection on record count: older units were never inspected in Soul OS.
async function unapprovedCheckins(query, area, from, to, today) {
  if (!(await tableUsed(query, 'unit_inspections'))) return null;
  const { rows } = await query(
    `SELECT COUNT(*)::int AS n
     FROM reservations r JOIN units u ON u.id = r.unit_id
     WHERE r.status <> 'cancelled'
       AND COALESCE(r.is_owner_reservation, 0)::int <> 1
       AND lower(trim(COALESCE(r.booking_source, ''))) <> 'owner'
       AND r.check_in::date >= $1::date AND r.check_in::date < $2::date AND r.check_in::date <= $3::date
       AND EXISTS (SELECT 1 FROM unit_inspections i WHERE i.unit_id = r.unit_id)
       AND NOT EXISTS (
         SELECT 1 FROM unit_inspections i
         WHERE i.unit_id = r.unit_id AND i.checklist_approved_at IS NOT NULL AND i.checklist_approved_at::date <= r.check_in::date
       )
       AND ${inArea(area)}`,
    [from, to, today]
  );
  return rows[0].n;
}

async function guestRating(query, area, from, to) {
  const { rows } = await query(
    `SELECT AVG(g.rating)::float AS avg, COUNT(*)::int AS n
     FROM guest_reviews g
     JOIN reservations r ON r.id = g.reservation_id
     JOIN units u ON u.id = r.unit_id
     WHERE g.rating IS NOT NULL AND g.rated_at IS NOT NULL
       AND ${CAIRO('g.rated_at')} >= $1 AND ${CAIRO('g.rated_at')} < $2 AND ${inArea(area)}`,
    [from, to]
  );
  return rows[0].n ? Math.round(rows[0].avg * 100) / 100 : null;
}

async function guestOverdueShare(query, asOf) {
  const { rows } = await query(
    `SELECT COALESCE(SUM(r.total_amount), 0)::float AS value,
            COALESCE(SUM(GREATEST(0, r.total_amount - COALESCE(r.amount_paid, 0) - COALESCE(r.written_off_amount, 0))), 0)::float AS unpaid
     FROM reservations r
     WHERE r.status <> 'cancelled'
       AND COALESCE(r.is_owner_reservation, 0)::int <> 1
       AND lower(trim(COALESCE(r.booking_source, ''))) <> 'owner'
       AND COALESCE(r.total_amount, 0) > 0
       AND r.check_out::date <= $1::date AND r.check_out::date > $1::date - 90`,
    [asOf]
  );
  return share(rows[0].unpaid, rows[0].value);
}

// Stays whose 7-day refund window ended in this week.
async function depositsRefunded7d(query, from, to, today) {
  const { rows } = await query(
    `SELECT COUNT(*)::int AS due,
            COUNT(*) FILTER (WHERE r.insurance_refunded_at IS NOT NULL
              AND ${CAIRO('r.insurance_refunded_at')} <= r.check_out::date + 7)::int AS on_time
     FROM reservations r
     WHERE r.status <> 'cancelled' AND COALESCE(r.insurance, 0) > 0
       AND r.check_out::date + 7 >= $1::date AND r.check_out::date + 7 < $2::date AND r.check_out::date + 7 <= $3::date`,
    [from, to, today]
  );
  return share(rows[0].on_time, rows[0].due);
}

async function cashForecastUpdated(query, from, to) {
  if (!(await tableUsed(query, 'cash_forecast_entries'))) return null;
  const { rows } = await query(
    `SELECT EXISTS (
       SELECT 1 FROM cash_forecast_entries
       WHERE ${CAIRO('COALESCE(updated_at, created_at)')} >= $1 AND ${CAIRO('COALESCE(updated_at, created_at)')} < $2
     ) AS done`,
    [from, to]
  );
  return rows[0].done ? 1 : 0;
}

/**
 * The HR oversight items, from the scorecards themselves, for the same week number on each card.
 * A card counts as on time when every item due that week has a number entered by its deadline
 * (Thursday 5 PM) — numbers Soul OS saved count as on time.
 */
async function checklistOversight(query, week) {
  const { loadScorecardWeekStatus } = require('./kpiScorecardOversight');
  return loadScorecardWeekStatus(query, week);
}

async function cvsScreened(query, from, to) {
  if (!(await tableUsed(query, 'job_applications'))) return null;
  const { rows } = await query(
    `SELECT COUNT(*)::int AS n FROM job_applications
     WHERE hr_status IN ('Accepted', 'Rejected')
       AND ${CAIRO('COALESCE(updated_at, created_at)')} >= $1 AND ${CAIRO('COALESCE(updated_at, created_at)')} < $2`,
    [from, to]
  );
  return rows[0].n;
}

async function candidateSourceRecorded(query, from, to) {
  if (!(await tableUsed(query, 'job_applications'))) return null;
  const { rows } = await query(
    `SELECT COUNT(*)::int AS n,
            -- source defaults to 'website' on every row, so only a real channel (or headhunted) counts.
            COUNT(*) FILTER (WHERE NULLIF(trim(COALESCE(source_channel, '')), '') IS NOT NULL OR source = 'headhunted')::int AS known
     FROM job_applications WHERE ${CAIRO('created_at')} >= $1 AND ${CAIRO('created_at')} < $2`,
    [from, to]
  );
  return share(rows[0].known, rows[0].n);
}

async function guestInquiriesAds(query, from, to) {
  if (!(await tableUsed(query, 'inbox_conversations'))) return null;
  const { rows } = await query(
    `SELECT COUNT(*)::int AS n FROM inbox_conversations
     WHERE created_at >= ${CAIRO_MS('$1')} AND created_at < ${CAIRO_MS('$2')}
       AND (NULLIF(trim(COALESCE(ad_id, '')), '') IS NOT NULL OR NULLIF(trim(COALESCE(ad_ref_json, '')), '') IS NOT NULL)`,
    [from, to]
  );
  return rows[0].n;
}

async function firstReplies(query, from, to) {
  if (!(await tableUsed(query, 'inbox_responses'))) return null;
  const { rows } = await query(
    `SELECT channel_kind, seconds_sla FROM inbox_responses
     WHERE is_first = 1 AND responded_at >= ${CAIRO_MS('$1')} AND responded_at < ${CAIRO_MS('$2')}`,
    [from, to]
  );
  return rows.map((r) => ({ channel: String(r.channel_kind || '').toLowerCase(), seconds: Number(r.seconds_sla) || 0 }));
}

function median(values) {
  if (!values.length) return null;
  const s = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

async function newListings(query, area, from, to) {
  if (!(await tableUsed(query, 'channel_unit_mappings'))) return null;
  const { rows } = await query(
    `SELECT COUNT(DISTINCT m.unit_id)::int AS n
     FROM channel_unit_mappings m JOIN units u ON u.id = m.unit_id
     WHERE ${CAIRO('m.created_at')} >= $1 AND ${CAIRO('m.created_at')} < $2
       AND NOT EXISTS (SELECT 1 FROM channel_unit_mappings e WHERE e.unit_id = m.unit_id AND e.created_at < $1::date)
       ${area ? `AND ${inArea(area)}` : ''}`,
    [from, to]
  );
  return rows[0].n;
}

async function activeBrokers(query, asOf) {
  const { rows } = await query(
    `SELECT COUNT(DISTINCT lower(trim(r.broker_name)))::int AS n
     FROM reservations r
     WHERE r.status <> 'cancelled' AND NULLIF(trim(COALESCE(r.broker_name, '')), '') IS NOT NULL
       AND ${CAIRO('r.created_at')} <= $1::date AND ${CAIRO('r.created_at')} > $1::date - 30`,
    [asOf]
  );
  return rows[0].n;
}

// Measured now: a booking paid up later no longer counts.
async function bookingsWithoutDeposit(query, from, to, today) {
  const { rows } = await query(
    `SELECT COUNT(*)::int AS n FROM reservations r
     WHERE r.status <> 'cancelled'
       AND COALESCE(r.is_owner_reservation, 0)::int <> 1
       AND lower(trim(COALESCE(r.booking_source, ''))) <> 'owner'
       AND COALESCE(r.total_amount, 0) > 0
       AND ${CAIRO('r.created_at')} >= $1 AND ${CAIRO('r.created_at')} < $2
       -- made before the measured day started, so each has had at least 24 hours to pay
       AND r.created_at < ($3::date::timestamp AT TIME ZONE 'Africa/Cairo')
       AND COALESCE(r.amount_paid, 0) < 0.5 * r.total_amount`,
    [from, to, today]
  );
  return rows[0].n;
}

async function channelAndBrokerRecorded(query, from, to) {
  const { rows } = await query(
    `SELECT r.booking_source, r.booking_id, r.broker_name FROM reservations r
     WHERE r.status <> 'cancelled'
       AND COALESCE(r.is_owner_reservation, 0)::int <> 1
       AND lower(trim(COALESCE(r.booking_source, ''))) <> 'owner'
       AND ${CAIRO('r.created_at')} >= $1 AND ${CAIRO('r.created_at')} < $2`,
    [from, to]
  );
  const { normalizeBookingSource } = require('./bookingSources');
  let good = 0;
  for (const r of rows) {
    const source = normalizeBookingSource(r.booking_source, { hasBookingId: Boolean(r.booking_id) });
    const hasChannel = source && source !== 'Manual' && source !== 'Excel';
    const brokerOk = source !== 'Broker' || String(r.broker_name || '').trim();
    if (hasChannel && brokerOk) good += 1;
  }
  return share(good, rows.length);
}

/* ───────────── entry point ───────────── */

/**
 * Adds the wanted extra sources for one week to `out` (Map source → number | null).
 * @param ctx { startsOn, week, today }
 */
async function computeExtraValues(query, wanted, { startsOn, week, today }, out) {
  const want = (k) => wanted.has(k);
  if (!Object.keys(EXTRA_SOURCES).some(want)) return out;
  const from = weekStart(startsOn, week);
  const to = addDays(from, 7);
  const lastDay = addDays(to, -1);
  const asOf = lastDay < today ? lastDay : today;
  const start = weekStart(startsOn, 1);

  if (want('owner_leads')) out.set('owner_leads', await ownerLeads(query, from, to));
  for (const area of ['galala', 'new_cairo', 'gouna', 'north_coast']) {
    if (want(`units_signed_${area}`)) out.set(`units_signed_${area}`, await unitsSigned(query, area, from, to));
    if (want(`units_signed_${area}_total`)) out.set(`units_signed_${area}_total`, await unitsSigned(query, area, start, to));
  }
  if (want('owner_complaints_48h')) out.set('owner_complaints_48h', await ownerComplaints48h(query, null, from, to));
  for (const area of ['north_coast', 'sokhna_gouna']) {
    if (want(`owner_complaints_48h_${area}`)) out.set(`owner_complaints_48h_${area}`, await ownerComplaints48h(query, area, from, to));
    if (want(`units_approved_${area}`)) out.set(`units_approved_${area}`, await unitsApproved(query, area, from, to));
    if (want(`unapproved_checkins_${area}`)) out.set(`unapproved_checkins_${area}`, await unapprovedCheckins(query, area, from, to, today));
    if (want(`guest_rating_${area}`)) out.set(`guest_rating_${area}`, await guestRating(query, area, from, to));
  }
  if (want('guest_overdue_share')) out.set('guest_overdue_share', await guestOverdueShare(query, asOf));
  if (want('deposits_refunded_7d')) out.set('deposits_refunded_7d', await depositsRefunded7d(query, from, to, today));
  if (want('cash_forecast_updated')) out.set('cash_forecast_updated', await cashForecastUpdated(query, from, to));
  if (want('checklists_on_time') || want('sample_checks') || want('wrong_numbers')) {
    const s = await checklistOversight(query, week);
    if (want('checklists_on_time')) out.set('checklists_on_time', s.onTimeShare);
    if (want('sample_checks')) out.set('sample_checks', s.checked);
    if (want('wrong_numbers')) out.set('wrong_numbers', s.wrong);
  }
  if (want('cvs_screened')) out.set('cvs_screened', await cvsScreened(query, from, to));
  if (want('candidate_source_recorded')) out.set('candidate_source_recorded', await candidateSourceRecorded(query, from, to));
  if (want('guest_inquiries_ads')) out.set('guest_inquiries_ads', await guestInquiriesAds(query, from, to));
  if (want('first_reply_minutes') || want('whatsapp_reply_5min')) {
    const replies = await firstReplies(query, from, to);
    if (want('first_reply_minutes')) {
      const m = replies ? median(replies.map((r) => r.seconds)) : null;
      out.set('first_reply_minutes', m === null ? null : Math.round((m / 60) * 10) / 10);
    }
    if (want('whatsapp_reply_5min')) {
      const wa = replies ? replies.filter((r) => r.channel.includes('whatsapp')) : null;
      out.set('whatsapp_reply_5min', wa ? share(wa.filter((r) => r.seconds <= 300).length, wa.length) : null);
    }
  }
  if (want('new_listings_north_coast')) out.set('new_listings_north_coast', await newListings(query, 'north_coast', from, to));
  if (want('new_listings')) out.set('new_listings', await newListings(query, null, from, to));
  if (want('active_brokers')) out.set('active_brokers', await activeBrokers(query, asOf));
  if (want('bookings_without_deposit')) out.set('bookings_without_deposit', await bookingsWithoutDeposit(query, from, to, today));
  if (want('channel_and_broker_recorded')) out.set('channel_and_broker_recorded', await channelAndBrokerRecorded(query, from, to));
  return out;
}

module.exports = { EXTRA_SOURCES, EXTRA_RULES, computeExtraValues, median, AREA_PATTERN, inArea, CAIRO };
