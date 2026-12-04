/**
 * Guest notifications that come from time passing or from work done by the team (run every minute):
 * - the day before check-in (from noon Cairo): "Your stay starts tomorrow";
 * - check-out morning (9 AM to noon): "Check-out is today";
 * - a housekeeping request the guest made moves on (scheduled, cleaning now, done, cancelled).
 * Each goes out once (guest_notifications.dedupe_key / housekeeping_tasks.guest_notified_stage) and only
 * between 9 AM and 11 PM Cairo.
 */
const { query } = require('../config/db');
const { cairoParts } = require('./hrRules');
const guestNotify = require('../services/guestNotifications');

const STAGE_OF = {
  accepted: 'scheduled',
  in_progress: 'in_progress',
  submitted: 'done',
  approved: 'done',
  ready: 'done',
  done: 'done',
  completed: 'done',
  cancelled: 'cancelled',
};

const HOUSEKEEPING_TEXT = {
  scheduled: ['Housekeeping is scheduled', 'Our team accepted your housekeeping request.'],
  in_progress: ['Housekeeping is on it', 'Our team is cleaning now.'],
  done: ['Housekeeping is done', 'Your home is fresh and ready. Enjoy your stay!'],
  cancelled: ['Housekeeping request cancelled', 'Your housekeeping request was cancelled. Chat with us if you still need it.'],
};

function housekeepingStage(status) {
  return STAGE_OF[String(status || '').toLowerCase()] || null;
}

function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

async function sendGuestReminders({ now = new Date() } = {}) {
  const { date, minutes } = cairoParts(now);
  if (minutes < 9 * 60 || minutes >= 23 * 60) return 0;
  let sent = 0;

  if (minutes >= 12 * 60) {
    const { rows } = await query(
      `SELECT id, guest_email, listing_title, checkin, checkout FROM bookings
        WHERE status = 'confirmed' AND checkin::date = $1::date`,
      [addDays(date, 1)]
    );
    for (const b of rows) {
      const row = await guestNotify.notifyGuest({
        email: b.guest_email,
        type: 'checkin_reminder',
        title: 'Your stay starts tomorrow',
        body: `${guestNotify.stayText(b)}. Check-in details are in My bookings. Safe travels!`,
        bookingId: b.id,
        dedupeKey: `checkin:${b.id}`,
      });
      if (row) sent += 1;
    }
  }

  if (minutes < 12 * 60) {
    const { rows } = await query(
      `SELECT id, guest_email, listing_title, checkin, checkout FROM bookings
        WHERE status = 'confirmed' AND checkout::date = $1::date`,
      [date]
    );
    for (const b of rows) {
      const row = await guestNotify.notifyGuest({
        email: b.guest_email,
        type: 'checkout_reminder',
        title: 'Check-out is today',
        body: `${guestNotify.stayText(b)}. Thank you for staying with Soul. We hope to see you again!`,
        bookingId: b.id,
        dedupeKey: `checkout:${b.id}`,
      });
      if (row) sent += 1;
    }
  }

  const { rows: tasks } = await query(
    `SELECT ht.id, ht.status, ht.guest_notified_stage, b.id AS booking_id, b.guest_email
       FROM housekeeping_tasks ht
       JOIN bookings b ON b.id = ht.booking_id
      WHERE ht.source = 'guest_request'
        AND ht.updated_at > now() - interval '1 day'
      LIMIT 200`
  );
  for (const t of tasks) {
    const stage = housekeepingStage(t.status);
    if (!stage || stage === t.guest_notified_stage) continue;
    await query(`UPDATE housekeeping_tasks SET guest_notified_stage = $2 WHERE id = $1`, [t.id, stage]);
    const [title, body] = HOUSEKEEPING_TEXT[stage];
    const row = await guestNotify.notifyGuest({
      email: t.guest_email,
      type: 'housekeeping_update',
      title,
      body,
      bookingId: t.booking_id,
      dedupeKey: `housekeeping:${t.id}:${stage}`,
    });
    if (row) sent += 1;
  }
  return sent;
}

let running = false;
function startGuestReminderJob() {
  const interval = Number(process.env.GUEST_REMINDER_INTERVAL_MS || 60000);
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      const n = await sendGuestReminders();
      if (n) console.log(`[guest-reminders] sent ${n}`);
    } catch (err) {
      if (!['42P01', '42703'].includes(err.code)) console.error('[guest-reminders]', err.message);
    } finally {
      running = false;
    }
  }, interval);
  if (timer.unref) timer.unref();
  return timer;
}

module.exports = { housekeepingStage, sendGuestReminders, startGuestReminderJob };
