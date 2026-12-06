/**
 * Soul Points.
 *  - Earned: 1 point per EGP of a stay, once, when the stay is checked out (lib/stayLifecycle completeCheckout),
 *    for any stay whose guest email matches a Soul account. Owner stays earn nothing.
 *  - Spent: at booking, as a discount at the rate set on the promo codes page ("X points = Y EGP").
 *    Points can cover the whole stay. A cancelled, rejected, expired or deleted booking gets its points back
 *    (refundCancelledRedemptions, run every minute by the hold-expiry job).
 * Every change goes through soul_points_ledger; profiles.soul_points is the running balance.
 */
const { pool, query } = require('../config/db');

const RATE_KEY = 'soul_points_rate';

/** { points, egp } with both > 0, or null when spending is switched off. */
function cleanRate(raw) {
  const points = Math.floor(Number(raw?.points));
  const egp = Number(raw?.egp);
  if (!(points > 0) || !(egp > 0) || points > 1_000_000 || egp > 1_000_000) return null;
  return { points, egp: Math.round(egp * 100) / 100 };
}

async function getPointsRate() {
  const { getSetting } = require('./siteSettings');
  return cleanRate(await getSetting(RATE_KEY, null));
}

async function setPointsRate(raw, userId) {
  const { setSetting } = require('./siteSettings');
  if (raw === null) {
    await setSetting(RATE_KEY, null, userId);
    return null;
  }
  const rate = cleanRate(raw);
  if (!rate) throw Object.assign(new Error('Enter how many points equal how many EGP (both above 0).'), { status: 400 });
  await setSetting(RATE_KEY, rate, userId);
  return rate;
}

/** What a balance is worth in whole EGP. */
function pointsValueEgp(balance, rate) {
  if (!rate || !(balance > 0)) return 0;
  return Math.floor((balance * rate.egp) / rate.points);
}

/**
 * How many points to spend on a booking total, and the discount they give. No cap: points may cover the whole
 * stay. Never spends more points than the balance, never discounts more than the total.
 */
function planRedemption({ balance, total, rate }) {
  const value = pointsValueEgp(balance, rate);
  const discount = Math.max(0, Math.min(value, Math.floor(Number(total) || 0)));
  if (!discount) return { pointsUsed: 0, discount: 0 };
  const pointsUsed = Math.min(Math.floor(balance), Math.ceil((discount * rate.points) / rate.egp));
  return { pointsUsed, discount };
}

/** Points a finished stay earns: 1 per EGP of its total (USD stays converted at their rate). */
function stayPoints(stay) {
  if (!stay || Number(stay.is_owner_reservation) === 1 || stay.is_owner_reservation === true) return 0;
  const total = Number(stay.total_amount) || 0;
  const rate = String(stay.currency || 'EGP').toUpperCase() === 'USD' ? Number(stay.exchange_rate) || 0 : 1;
  return Math.max(0, Math.round(total * rate));
}

async function profileForEmail(db, email) {
  const e = String(email || '').trim().toLowerCase();
  if (!e) return null;
  const { rows } = await db.query(`SELECT id FROM profiles WHERE lower(email) = $1 AND deleted_at IS NULL LIMIT 1`, [e]);
  return rows[0]?.id || null;
}

/** Award a checked-out stay's points once. Returns { awarded, points } or null when nothing is due. */
async function awardPointsForStay(reservationId) {
  const { rows } = await query(
    `SELECT id, booking_id, guest_email, total_amount, currency, exchange_rate, is_owner_reservation, status
     FROM reservations WHERE id = $1`,
    [reservationId]
  );
  const stay = rows[0];
  if (!stay || stay.status !== 'checked_out') return null;
  const points = stayPoints(stay);
  if (!points) return null;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const profileId = await profileForEmail(client, stay.guest_email);
    if (!profileId) {
      await client.query('ROLLBACK');
      return null;
    }
    // A booking already rewarded (the old award at acceptance) earns nothing more.
    const { rows: done } = await client.query(
      `SELECT 1 FROM soul_points_ledger
       WHERE points > 0 AND reason <> 'redeem_refund'
         AND (reservation_id = $1 OR ($2::uuid IS NOT NULL AND booking_id = $2::uuid))
       LIMIT 1`,
      [stay.id, stay.booking_id]
    );
    if (done[0]) {
      await client.query('ROLLBACK');
      return { awarded: false, points: 0 };
    }
    await client.query(
      `INSERT INTO soul_points_ledger (profile_id, booking_id, reservation_id, points, reason) VALUES ($1, $2, $3, $4, 'stay_checkout')`,
      [profileId, stay.booking_id, stay.id, points]
    );
    await client.query(`UPDATE profiles SET soul_points = soul_points + $2 WHERE id = $1`, [profileId, points]);
    await client.query('COMMIT');
    require('../services/guestNotifications')
      .notifyGuest({
        profileId,
        type: 'points_earned',
        title: `You earned ${points.toLocaleString('en-US')} Soul Points`,
        body: 'Thank you for staying with us. Use your points on your next booking.',
        bookingId: stay.booking_id,
        dedupeKey: `points_earned:${stay.id}`,
      })
      .catch(() => {});
    return { awarded: true, points };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Take points off a guest for a booking (one redemption per booking). `allowLess` spends what is left when the
 * balance dropped since the guest checked out (card payments confirm later). Returns the points taken.
 */
async function redeemPoints({ profileId, bookingId, points, allowLess = false }) {
  const want = Math.floor(Number(points) || 0);
  if (!profileId || !bookingId || want <= 0) return 0;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(`SELECT soul_points FROM profiles WHERE id = $1 FOR UPDATE`, [profileId]);
    const balance = Number(rows[0]?.soul_points) || 0;
    const take = allowLess ? Math.min(want, balance) : want;
    if (take <= 0 || take > balance) {
      await client.query('ROLLBACK');
      if (allowLess) return 0;
      throw Object.assign(new Error('You no longer have enough Soul Points for this discount.'), { status: 409 });
    }
    await client.query(
      `INSERT INTO soul_points_ledger (profile_id, booking_id, points, reason) VALUES ($1, $2, $3, 'redeem')`,
      [profileId, bookingId, -take]
    );
    await client.query(`UPDATE profiles SET soul_points = soul_points - $2 WHERE id = $1`, [profileId, take]);
    await client.query('COMMIT');
    return take;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** Give points back for bookings that were cancelled, rejected, expired or deleted. Returns the count. */
async function refundCancelledRedemptions() {
  const { rows } = await query(
    `SELECT l.profile_id, l.booking_id, -l.points AS points
     FROM soul_points_ledger l
     JOIN bookings b ON b.id = l.booking_id
     WHERE l.reason = 'redeem'
       AND (b.status IN ('cancelled', 'rejected') OR b.deleted_at IS NOT NULL
            -- accepted, then the stay itself was cancelled by staff
            OR (EXISTS (SELECT 1 FROM reservations r WHERE r.booking_id = l.booking_id AND r.status = 'cancelled')
                AND NOT EXISTS (SELECT 1 FROM reservations r WHERE r.booking_id = l.booking_id AND r.status <> 'cancelled')))
       AND NOT EXISTS (SELECT 1 FROM soul_points_ledger r WHERE r.booking_id = l.booking_id AND r.reason = 'redeem_refund')
     LIMIT 100`
  );
  let refunded = 0;
  for (const r of rows) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const ins = await client.query(
        `INSERT INTO soul_points_ledger (profile_id, booking_id, points, reason) VALUES ($1, $2, $3, 'redeem_refund')
         ON CONFLICT DO NOTHING RETURNING id`,
        [r.profile_id, r.booking_id, r.points]
      );
      if (ins.rows[0]) await client.query(`UPDATE profiles SET soul_points = soul_points + $2 WHERE id = $1`, [r.profile_id, r.points]);
      await client.query('COMMIT');
      if (ins.rows[0]) refunded += 1;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('[points] refund failed', err.message);
    } finally {
      client.release();
    }
  }
  return refunded;
}

/** A guest's balance, its EGP value, the rate and the latest ledger lines. */
async function pointsSummary(profileId) {
  const [{ rows: p }, { rows: history }, rate] = await Promise.all([
    query(`SELECT soul_points FROM profiles WHERE id = $1`, [profileId]),
    query(
      `SELECT l.id, l.points, l.reason, l.created_at, COALESCE(b.listing_title, u.title) AS listing_title
       FROM soul_points_ledger l
       LEFT JOIN bookings b ON b.id = l.booking_id
       LEFT JOIN reservations r ON r.id = l.reservation_id
       LEFT JOIN units u ON u.id = r.unit_id
       WHERE l.profile_id = $1 ORDER BY l.created_at DESC, l.id DESC LIMIT 50`,
      [profileId]
    ),
    getPointsRate(),
  ]);
  const balance = Number(p[0]?.soul_points) || 0;
  return { balance, rate, value_egp: pointsValueEgp(balance, rate), history };
}

module.exports = {
  RATE_KEY,
  cleanRate,
  getPointsRate,
  setPointsRate,
  pointsValueEgp,
  planRedemption,
  stayPoints,
  awardPointsForStay,
  redeemPoints,
  refundCancelledRedemptions,
  pointsSummary,
};
