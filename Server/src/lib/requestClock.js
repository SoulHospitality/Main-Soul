/**
 * The clock on online reservation requests (website and app bookings waiting for a reservations agent).
 *
 * - Unassigned for 1 counted hour: given to the active reservations agent with the fewest open requests
 *   (random on a tie).
 * - Assigned: the agent is reminded every 30 counted minutes. After 6 counted hours the reminders turn
 *   urgent (loud channel) every 10 minutes for up to 2 hours, and the reservations manager and CEO are told once.
 * - A whole day (24 real hours) after the request without an answer, its nights stop blocking the calendar
 *   (dates_released_at). The request stays; accepting it later checks the nights are still free.
 *
 * "Counted" time is 9 AM to 11 PM Cairo: nothing is counted or sent at night, so a request made at night
 * starts counting at 9 AM. Paid card bookings never lose their nights.
 */
const { query } = require('../config/db');
const { notifyStaff } = require('../services/pmsNotifications');

const TIMEZONE = 'Africa/Cairo';
const DAY_START_H = 9;
const DAY_END_H = 23;
const ASSIGN_AFTER_MIN = 60;
const REMIND_EVERY_MIN = 30;
const URGENT_AFTER_MIN = 6 * 60;
const URGENT_EVERY_MIN = 10;
const URGENT_FOR_MIN = 2 * 60;
const RELEASE_AFTER_MS = 24 * 60 * 60 * 1000;
const MIN = 60 * 1000;

const fmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function cairo(date) {
  const p = Object.fromEntries(fmt.formatToParts(date).map((x) => [x.type, Number(x.value)]));
  return p;
}

/** Cairo's offset from UTC at this instant, in ms (2 or 3 hours with summer time). */
function offsetMs(date) {
  const p = cairo(date);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** UTC instant of a Cairo wall-clock time. */
function cairoInstant(y, m, d, h) {
  const guess = Date.UTC(y, m - 1, d, h);
  return guess - offsetMs(new Date(guess - 2 * 60 * MIN));
}

function isActiveTime(now = new Date()) {
  const h = cairo(now).hour;
  return h >= DAY_START_H && h < DAY_END_H;
}

/** Counted minutes (9 AM–11 PM Cairo) between two instants. */
function activeMinutesBetween(from, to) {
  const a = new Date(from).getTime();
  const b = new Date(to).getTime();
  if (!(b > a)) return 0;
  const start = cairo(new Date(a));
  let total = 0;
  for (let i = 0; ; i += 1) {
    const day = new Date(Date.UTC(start.year, start.month - 1, start.day + i));
    const y = day.getUTCFullYear();
    const m = day.getUTCMonth() + 1;
    const d = day.getUTCDate();
    const ws = cairoInstant(y, m, d, DAY_START_H);
    if (ws >= b) break;
    const we = cairoInstant(y, m, d, DAY_END_H);
    total += Math.max(0, Math.min(b, we) - Math.max(a, ws));
    if (i > 400) break;
  }
  return Math.floor(total / MIN);
}

/**
 * What the clock should do with one open request now. Pure, so it can be tested:
 * 'release' | 'assign' | 'remind' | 'urgent' | 'escalate' | null (several may apply; release comes first).
 */
function nextSteps(b, now = new Date()) {
  const steps = [];
  const created = new Date(b.created_at);
  const paid = String(b.payment_status || '').toLowerCase() === 'paid';
  if (!b.dates_released_at && !paid && now - created >= RELEASE_AFTER_MS) steps.push('release');
  if (!isActiveTime(now)) return steps;
  if (!b.assigned_sales_id) {
    if (activeMinutesBetween(created, now) >= ASSIGN_AFTER_MIN) steps.push('assign');
    return steps;
  }
  const start = b.assigned_at ? new Date(b.assigned_at) : created;
  const elapsed = activeMinutesBetween(start, now);
  const since = activeMinutesBetween(b.last_reminder_at ? new Date(b.last_reminder_at) : start, now);
  if (elapsed < URGENT_AFTER_MIN) {
    if (since >= REMIND_EVERY_MIN) steps.push('remind');
  } else if (elapsed < URGENT_AFTER_MIN + URGENT_FOR_MIN) {
    if (!b.escalated_at) steps.push('escalate');
    else if (since >= URGENT_EVERY_MIN) steps.push('urgent');
  }
  return steps;
}

/** Active reservations agent with the fewest open online requests; random on a tie. */
async function pickAgentWithFewestOpen() {
  const { rows } = await query(
    `SELECT s.id
       FROM staff_users s
       LEFT JOIN (
         SELECT assigned_sales_id AS staff_id, COUNT(*)::int AS cnt
           FROM bookings
          WHERE status IN ('pending', 'held') AND assigned_sales_id IS NOT NULL
          GROUP BY assigned_sales_id
       ) load ON load.staff_id = s.id
      WHERE COALESCE(s.is_active, 1)::int = 1
        AND s.role IN ('reservations_web', 'reservations')
      ORDER BY COALESCE(load.cnt, 0) ASC, random()
      LIMIT 1`
  );
  return rows[0]?.id || null;
}

function describe(b) {
  const guest = b.guest_name || 'A guest';
  const unit = b.listing_title || 'a unit';
  return { guest, unit };
}

function hoursText(min) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h}h${m ? ` ${m}m` : ''}` : `${m}m`;
}

async function stamp(id, sql, params = []) {
  await query(`UPDATE bookings SET ${sql} WHERE id = $1`, [id, ...params]);
}

async function runRequestClock({ now = new Date() } = {}) {
  const { rows } = await query(
    `SELECT id, status, created_at, assigned_sales_id, assigned_at, reminder_count, last_reminder_at, escalated_at,
            dates_released_at, payment_status, guest_name, listing_title, checkin, checkout
       FROM bookings
      WHERE status IN ('pending', 'held')
        AND hold_expires_at IS NULL
        AND created_at > now() - interval '30 days'
      ORDER BY created_at
      LIMIT 500`
  );
  const done = { released: 0, assigned: 0, reminded: 0, urgent: 0 };
  for (const b of rows) {
    const steps = nextSteps(b, now);
    if (!steps.length) continue;
    const { guest, unit } = describe(b);

    if (steps.includes('release')) {
      const { rowCount } = await query(
        `UPDATE bookings SET dates_released_at = now() WHERE id = $1 AND dates_released_at IS NULL AND status IN ('pending','held')`,
        [b.id]
      );
      if (rowCount) {
        done.released += 1;
        if (isActiveTime(now)) {
          await notifyStaff({
            roles: ['reservations_manager'],
            userIds: b.assigned_sales_id ? [b.assigned_sales_id] : [],
            type: 'request_released',
            title: `Dates released: ${guest}`,
            message: `${unit} · no answer for a day, so the nights are bookable again. The request is still in Online requests.`,
            entity_type: 'booking',
          });
        }
      }
    }

    if (steps.includes('assign')) {
      const agent = await pickAgentWithFewestOpen();
      if (!agent) continue;
      const { rows: updated } = await query(
        `UPDATE bookings
            SET assigned_sales_id = $2, assigned_at = now(), auto_assigned = true,
                reminder_count = 0, last_reminder_at = now(), escalated_at = NULL
          WHERE id = $1 AND assigned_sales_id IS NULL AND status IN ('pending','held')
          RETURNING id`,
        [b.id, agent]
      );
      if (!updated[0]) continue;
      done.assigned += 1;
      await notifyStaff({
        userIds: [agent],
        type: 'request_assigned',
        title: `New online request for you: ${guest}`,
        message: `${unit} · nobody took it for an hour, so it was assigned to you. Confirm or reject it within 6 hours.`,
        entity_type: 'booking',
      });
      continue;
    }

    if (steps.includes('remind')) {
      done.reminded += 1;
      await stamp(b.id, 'reminder_count = reminder_count + 1, last_reminder_at = now()');
      const waited = activeMinutesBetween(b.assigned_at || b.created_at, now);
      await notifyStaff({
        userIds: [b.assigned_sales_id],
        type: 'request_reminder',
        title: `Reply to ${guest}'s request`,
        message: `${unit} · waiting ${hoursText(waited)}. Confirm or reject it in Online requests.`,
        entity_type: 'booking',
      });
    } else if (steps.includes('escalate') || steps.includes('urgent')) {
      done.urgent += 1;
      const first = steps.includes('escalate');
      await stamp(
        b.id,
        `reminder_count = reminder_count + 1, last_reminder_at = now()${first ? ', escalated_at = now()' : ''}`
      );
      await notifyStaff({
        userIds: [b.assigned_sales_id],
        type: 'request_late',
        title: `LATE: ${guest}'s request needs an answer now`,
        message: `${unit} · over 6 hours without an answer. Confirm or reject it now.`,
        entity_type: 'booking',
        urgent: true,
      });
      if (first) {
        const { rows: who } = await query(`SELECT full_name FROM staff_users WHERE id = $1`, [b.assigned_sales_id]);
        await notifyStaff({
          roles: ['reservations_manager', 'admin'],
          excludeUserIds: [b.assigned_sales_id],
          type: 'request_escalated',
          title: `Online request late: ${guest}`,
          message: `${unit} · ${who[0]?.full_name || 'The agent'} hasn't answered for 6 hours.`,
          entity_type: 'booking',
          urgent: true,
        });
      }
    }
  }
  return done;
}

let running = false;
function startRequestClockJob() {
  const interval = Number(process.env.REQUEST_CLOCK_INTERVAL_MS || 60000);
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      const done = await runRequestClock();
      if (done.released || done.assigned || done.reminded || done.urgent) console.log('[request-clock]', JSON.stringify(done));
    } catch (err) {
      if (err.code !== '42703') console.error('[request-clock]', err.message);
    } finally {
      running = false;
    }
  }, interval);
  if (timer.unref) timer.unref();
  return timer;
}

module.exports = {
  activeMinutesBetween,
  isActiveTime,
  nextSteps,
  runRequestClock,
  startRequestClockJob,
  pickAgentWithFewestOpen,
  ASSIGN_AFTER_MIN,
  URGENT_AFTER_MIN,
};
