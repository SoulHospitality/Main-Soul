/**
 * Notifications for guests with an account (website or app): a list in the app (guest_notifications) and the
 * same message on their phones (guest_push_tokens). Guests are matched to bookings by email, as "My bookings"
 * does. Every function here is fire and forget: a failed notification never fails the action behind it.
 */
const { query } = require('../config/db');
const { pushToGuests } = require('../lib/push');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function profileIdForEmail(email) {
  const e = String(email || '').trim();
  if (!e) return null;
  const { rows } = await query(
    `SELECT id FROM profiles WHERE lower(email) = lower($1) AND deleted_at IS NULL ORDER BY created_at LIMIT 1`,
    [e]
  );
  return rows[0]?.id || null;
}

async function liveProfile(id) {
  const { rows } = await query(`SELECT id FROM profiles WHERE id = $1 AND deleted_at IS NULL`, [id]);
  return rows[0]?.id || null;
}

/**
 * Add a notification to the guest's list and push it to their phones. `dedupeKey` makes a one-time event
 * (a check-in reminder for one booking) go out once. Returns the stored row, or null when nothing was sent.
 */
async function notifyGuest({ profileId, email, type, title, body, bookingId = null, dedupeKey = null }) {
  if (!type || !title || !body) return null;
  const id = profileId && UUID_RE.test(String(profileId)) ? await liveProfile(String(profileId)) : await profileIdForEmail(email);
  if (!id) return null;
  const { rows } = await query(
    `INSERT INTO guest_notifications (profile_id, type, title, body, booking_id, dedupe_key)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (profile_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
     RETURNING *`,
    [id, String(type).slice(0, 60), String(title).slice(0, 120), String(body).slice(0, 300), bookingId && UUID_RE.test(String(bookingId)) ? bookingId : null, dedupeKey]
  );
  const row = rows[0];
  if (!row) return null;
  pushToGuests([id], {
    title: row.title,
    body: row.body,
    data: { audience: 'guest', notification_id: row.id, type: row.type, booking_id: row.booking_id },
  });
  return row;
}

function safely(fn) {
  return (...args) =>
    Promise.resolve()
      .then(() => fn(...args))
      .catch((err) => {
        if (err.code !== '42P01') console.warn('[guest-notify]', err.message);
        return null;
      });
}

function stayText(b) {
  const unit = b.listing_title || b.unit_title || 'your stay';
  const fmt = (d) => {
    const iso = d instanceof Date ? d.toISOString().slice(0, 10) : String(d || '').slice(0, 10);
    const [y, m, day] = iso.split('-').map(Number);
    if (!y) return '';
    return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  };
  const dates = b.checkin && b.checkout ? `${fmt(b.checkin)} – ${fmt(b.checkout)}` : '';
  return [unit, dates].filter(Boolean).join(', ');
}

const isCard = (b) => String(b?.payment_method || '').toLowerCase().includes('card') || String(b?.payment_method || '').toLowerCase().includes('paymob');

/** Right after the guest books: on hold (InstaPay / cash) or booked (card, paid). */
function bookingReceived(b) {
  if (!b?.id) return null;
  if (isCard(b)) {
    return notifyGuest({
      email: b.guest_email,
      type: 'booking_booked',
      title: 'Your reservation is booked',
      body: `${stayText(b)}. Payment received, thank you!`,
      bookingId: b.id,
      dedupeKey: `received:${b.id}`,
    });
  }
  return notifyGuest({
    email: b.guest_email,
    type: 'booking_on_hold',
    title: 'Your reservation is on hold',
    body: `${stayText(b)}. Someone will contact you within 6 hours. Please don't book again.`,
    bookingId: b.id,
    dedupeKey: `received:${b.id}`,
  });
}

function bookingConfirmed(b) {
  if (!b?.id) return null;
  return notifyGuest({
    email: b.guest_email,
    type: 'booking_confirmed',
    title: 'Your reservation is confirmed',
    body: `${stayText(b)}. We can't wait to host you.`,
    bookingId: b.id,
    dedupeKey: `confirmed:${b.id}`,
  });
}

function bookingRejected(b) {
  if (!b?.id) return null;
  return notifyGuest({
    email: b.guest_email,
    type: 'booking_rejected',
    title: "We couldn't confirm your reservation",
    body: `${stayText(b)}. Our team will contact you, or chat with us in the app.`,
    bookingId: b.id,
    dedupeKey: `rejected:${b.id}`,
  });
}

/** A payment the finance team approved, for a booking made on the website or in the app. */
async function paymentApproved(payment) {
  if (!payment?.id) return null;
  const { rows } = await query(
    `SELECT COALESCE(b.id, b2.id) AS booking_id, COALESCE(b.guest_email, b2.guest_email) AS guest_email
       FROM payments p
       LEFT JOIN bookings b ON b.id = p.booking_id
       LEFT JOIN reservations r ON r.id = p.reservation_id
       LEFT JOIN bookings b2 ON b2.id = r.booking_id
      WHERE p.id = $1 AND COALESCE(p.kind, 'collection') = 'collection'`,
    [payment.id]
  );
  const target = rows[0];
  const amount = Number(payment.amount) || 0;
  if (!target?.guest_email || amount <= 0) return null;
  return notifyGuest({
    email: target.guest_email,
    type: 'payment_received',
    title: 'Payment received',
    body: `We received EGP ${amount.toLocaleString('en-EG')}. Thank you!`,
    bookingId: target.booking_id,
    dedupeKey: `payment:${payment.id}`,
  });
}

/** A team member answered the guest's chat (website / app chat started while signed in). */
async function chatReply(conversationId, text) {
  const { rows } = await query(
    `SELECT profile_id FROM chatbot_sessions
      WHERE live_conversation_id = $1 AND mode = 'website' AND profile_id IS NOT NULL
      ORDER BY id DESC LIMIT 1`,
    [conversationId]
  );
  if (!rows[0]) return null;
  const preview = String(text || '').trim().slice(0, 140) || 'You have a new message.';
  return notifyGuest({ profileId: rows[0].profile_id, type: 'chat_reply', title: 'Soul team replied', body: preview });
}

module.exports = {
  notifyGuest: safely(notifyGuest),
  bookingReceived: safely(bookingReceived),
  bookingConfirmed: safely(bookingConfirmed),
  bookingRejected: safely(bookingRejected),
  paymentApproved: safely(paymentApproved),
  chatReply: safely(chatReply),
  stayText,
  _notifyGuest: notifyGuest,
};
