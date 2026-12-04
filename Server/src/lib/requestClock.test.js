const { describe, it, mock } = require('node:test');
const assert = require('node:assert');
const db = require('../config/db');

const calls = [];
let reply = () => ({ rows: [] });
mock.method(db, 'query', async (sql, params) => {
  calls.push({ sql, params });
  return reply(sql, params) || { rows: [] };
});

const { activeMinutesBetween, nextSteps, runRequestClock } = require('./requestClock');
const { lateStage, dueStage } = require('./shiftReminders');
const { housekeepingStage } = require('./guestReminders');
const { acceptWebsiteBooking } = require('../services/bookingWorkflow');

// December: Cairo is UTC+2. cairo('2026-12-04 10:00') = 08:00Z.
const cairo = (s) => new Date(`${s.replace(' ', 'T')}:00+02:00`);

describe('Online request clock: counted hours (9 AM–11 PM Cairo)', () => {
  it('counts daytime minutes and skips the night', () => {
    assert.equal(activeMinutesBetween(cairo('2026-12-04 10:00'), cairo('2026-12-04 11:00')), 60);
    assert.equal(activeMinutesBetween(cairo('2026-12-04 23:30'), cairo('2026-12-05 09:30')), 30);
    assert.equal(activeMinutesBetween(cairo('2026-12-04 22:30'), cairo('2026-12-05 09:30')), 60);
    assert.equal(activeMinutesBetween(cairo('2026-12-04 02:00'), cairo('2026-12-04 08:59')), 0);
  });

  it('handles summer time (Cairo UTC+3 in July)', () => {
    const t = (s) => new Date(`${s.replace(' ', 'T')}:00+03:00`);
    assert.equal(activeMinutesBetween(t('2026-07-10 08:00'), t('2026-07-10 10:00')), 60);
  });
});

describe('Online request clock: what happens next', () => {
  const base = { id: 'b1', payment_status: 'pending', dates_released_at: null };

  it('assigns an unassigned request after 1 counted hour, never at night', () => {
    const b = { ...base, created_at: cairo('2026-12-04 10:00'), assigned_sales_id: null };
    assert.deepEqual(nextSteps(b, cairo('2026-12-04 10:59')), []);
    assert.deepEqual(nextSteps(b, cairo('2026-12-04 11:00')), ['assign']);
    const night = { ...base, created_at: cairo('2026-12-04 22:30'), assigned_sales_id: null };
    assert.deepEqual(nextSteps(night, cairo('2026-12-05 02:00')), []);
    assert.deepEqual(nextSteps(night, cairo('2026-12-05 09:29')), []);
    assert.deepEqual(nextSteps(night, cairo('2026-12-05 09:30')), ['assign']);
  });

  it('reminds every 30 minutes, then urgent after 6 hours (manager told once), for 2 hours', () => {
    const assigned = cairo('2026-12-04 09:00');
    const b = { ...base, created_at: assigned, assigned_sales_id: 7, assigned_at: assigned, last_reminder_at: assigned };
    assert.deepEqual(nextSteps(b, cairo('2026-12-04 09:29')), []);
    assert.deepEqual(nextSteps(b, cairo('2026-12-04 09:30')), ['remind']);
    assert.deepEqual(nextSteps({ ...b, last_reminder_at: cairo('2026-12-04 14:40') }, cairo('2026-12-04 15:00')), ['escalate']);
    const escalated = { ...b, escalated_at: cairo('2026-12-04 15:00'), last_reminder_at: cairo('2026-12-04 15:00') };
    assert.deepEqual(nextSteps(escalated, cairo('2026-12-04 15:09')), []);
    assert.deepEqual(nextSteps(escalated, cairo('2026-12-04 15:10')), ['urgent']);
    assert.deepEqual(nextSteps({ ...escalated, last_reminder_at: cairo('2026-12-04 16:50') }, cairo('2026-12-04 17:00')), []);
  });

  it('frees the nights a whole day after the request, but never for a paid card booking', () => {
    const b = { ...base, created_at: cairo('2026-12-04 10:00'), assigned_sales_id: 7, assigned_at: cairo('2026-12-04 10:00'), escalated_at: cairo('2026-12-04 16:00'), last_reminder_at: cairo('2026-12-05 09:55') };
    assert.deepEqual(nextSteps(b, cairo('2026-12-05 09:59')), []);
    assert.deepEqual(nextSteps(b, cairo('2026-12-05 10:00')), ['release']);
    assert.deepEqual(nextSteps({ ...b, payment_status: 'paid' }, cairo('2026-12-05 10:00')), []);
    assert.deepEqual(nextSteps({ ...b, dates_released_at: cairo('2026-12-05 10:00') }, cairo('2026-12-05 10:01')), []);
    assert.deepEqual(nextSteps({ ...b, created_at: cairo('2026-12-04 01:00'), assigned_sales_id: null }, cairo('2026-12-05 02:00')), ['release']);
  });

  it('auto-assigns to the agent with the fewest open requests and tells them', async () => {
    calls.length = 0;
    reply = (sql) => {
      if (/AND hold_expires_at IS NULL\s+AND created_at > now\(\)/.test(sql)) {
        return { rows: [{ ...base, created_at: cairo('2026-12-04 11:00'), assigned_sales_id: null, guest_name: 'Mona', listing_title: 'GAIA 3BR' }] };
      }
      if (/FROM staff_users s\s+LEFT JOIN/.test(sql)) return { rows: [{ id: 12 }] };
      if (/auto_assigned = true/.test(sql)) return { rows: [{ id: 'b1' }] };
      if (/INSERT INTO notifications/.test(sql)) return { rows: [{ id: 1, user_id: 12, type: 'request_assigned', title: 't', message: 'm' }] };
      return { rows: [] };
    };
    const done = await runRequestClock({ now: cairo('2026-12-04 13:00') });
    assert.equal(done.assigned, 1);
    const picker = calls.find((c) => /FROM staff_users s\s+LEFT JOIN/.test(c.sql));
    assert.match(picker.sql, /ORDER BY COALESCE\(load\.cnt, 0\) ASC, random\(\)/);
    const update = calls.find((c) => /auto_assigned = true/.test(c.sql));
    assert.deepEqual(update.params, ['b1', 12]);
    assert.match(update.sql, /assigned_sales_id IS NULL/);
    const ins = calls.find((c) => /INSERT INTO notifications/.test(c.sql));
    assert.equal(ins.params[0], 12);
    assert.equal(ins.params[1], 'request_assigned');
    reply = () => ({ rows: [] });
  });
});

describe('Accepting a request whose nights were freed', () => {
  it('refuses when someone else has taken a night since', async () => {
    reply = (sql) => {
      if (/SELECT \* FROM bookings WHERE id = \$1/.test(sql)) {
        return { rows: [{ id: 'b1', status: 'pending', listing_wp_id: 55, checkin: '2026-12-20', checkout: '2026-12-22', dates_released_at: new Date(), assigned_sales_id: 1, total_egp: 1000, payment_method: 'instapay' }] };
      }
      if (/generate_series/.test(sql)) return { rows: [{ unit_id: 'u', wp_post_id: 55, date: '2026-12-21', source: 'reservation' }] };
      return { rows: [] };
    };
    await assert.rejects(
      acceptWebsiteBooking('b1', { id: 1, role: 'admin' }, { amountPaid: 500, evidenceUrl: 'x' }),
      (err) => err.status === 409 && /released/.test(err.message) && /2026-12-21/.test(err.message)
    );
    reply = () => ({ rows: [] });
  });
});

describe('Late clock-in and guest housekeeping stages', () => {
  it('sends urgent late reminders every 10 minutes for 2 hours after the start', () => {
    const start = 11 * 60;
    assert.equal(dueStage(start, start + 10), 0);
    assert.equal(lateStage(start, start + 9), 0);
    assert.equal(lateStage(start, start + 10), 3);
    assert.equal(lateStage(start, start + 19), 3);
    assert.equal(lateStage(start, start + 20), 4);
    assert.equal(lateStage(start, start + 119), 13);
    assert.equal(lateStage(start, start + 120), 0);
  });

  it('maps housekeeping statuses to what the guest is told', () => {
    assert.equal(housekeepingStage('pending'), null);
    assert.equal(housekeepingStage('accepted'), 'scheduled');
    assert.equal(housekeepingStage('in_progress'), 'in_progress');
    assert.equal(housekeepingStage('approved'), 'done');
    assert.equal(housekeepingStage('cancelled'), 'cancelled');
  });
});

