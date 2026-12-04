const { describe, it, mock } = require('node:test');
const assert = require('node:assert');
const db = require('../config/db');

const calls = [];
let reply = () => ({ rows: [] });
mock.method(db, 'query', async (sql, params) => {
  calls.push({ sql, params });
  return reply(sql, params) || { rows: [] };
});
const sent = [];
mock.method(globalThis, 'fetch', async (_url, init) => {
  sent.push(JSON.parse(init.body));
  return { json: async () => ({ data: [] }) };
});

const { messageFor } = require('../lib/push');
const guest = require('./guestNotifications');

const PROFILE = '11111111-2222-3333-4444-555555555555';
const BOOKING = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const tick = () => new Promise((r) => setTimeout(r, 20));

describe('Urgent pushes', () => {
  it('urgent uses the loud channel and is time-sensitive on iPhone; normal stays normal', () => {
    const urgent = messageFor('ExponentPushToken[a]', { title: 'Late', body: 'b', urgent: true });
    assert.equal(urgent.channelId, 'urgent');
    assert.equal(urgent.interruptionLevel, 'time-sensitive');
    const normal = messageFor('ExponentPushToken[a]', { title: 'Hi', body: 'b' });
    assert.equal(normal.channelId, 'default');
    assert.equal(normal.interruptionLevel, undefined);
  });
});

describe('Guest notifications', () => {
  it('InstaPay / cash: "on hold, someone will contact you within 6 hours", to the account with that email', async () => {
    calls.length = 0;
    sent.length = 0;
    reply = (sql) => {
      if (/FROM profiles WHERE lower\(email\)/.test(sql)) return { rows: [{ id: PROFILE }] };
      if (/INSERT INTO guest_notifications/.test(sql)) return { rows: [{ id: 9, profile_id: PROFILE, type: 'booking_on_hold', title: 'Your reservation is on hold', body: 'x', booking_id: BOOKING }] };
      if (/FROM guest_push_tokens/.test(sql)) return { rows: [{ token: 'ExponentPushToken[g1]' }] };
      return { rows: [] };
    };
    await guest.bookingReceived({ id: BOOKING, guest_email: 'Mona@x.com', payment_method: 'instapay', listing_title: 'GAIA 3BR', checkin: '2026-12-20', checkout: '2026-12-22' });
    await tick();
    const ins = calls.find((c) => /INSERT INTO guest_notifications/.test(c.sql));
    assert.equal(ins.params[0], PROFILE);
    assert.equal(ins.params[1], 'booking_on_hold');
    assert.match(ins.params[3], /within 6 hours/);
    assert.match(ins.params[3], /don't book again/);
    assert.equal(ins.params[5], `received:${BOOKING}`);
    assert.match(ins.sql, /ON CONFLICT \(profile_id, dedupe_key\)/);
    assert.equal(sent.flat()[0].to, 'ExponentPushToken[g1]');
    assert.equal(sent.flat()[0].data.audience, 'guest');
  });

  it('card bookings get "Your reservation is booked"', async () => {
    calls.length = 0;
    await guest.bookingReceived({ id: BOOKING, guest_email: 'm@x.com', payment_method: 'paymob_card' });
    const ins = calls.find((c) => /INSERT INTO guest_notifications/.test(c.sql));
    assert.equal(ins.params[2], 'Your reservation is booked');
  });

  it('sends nothing when no live account has that email, and never throws', async () => {
    calls.length = 0;
    reply = () => ({ rows: [] });
    const out = await guest.bookingConfirmed({ id: BOOKING, guest_email: 'nobody@x.com' });
    assert.equal(out, null);
    assert.equal(calls.some((c) => /INSERT INTO guest_notifications/.test(c.sql)), false);
    reply = () => { throw new Error('db down'); };
    assert.equal(await guest.bookingRejected({ id: BOOKING, guest_email: 'm@x.com' }), null);
    reply = () => ({ rows: [] });
  });
});
