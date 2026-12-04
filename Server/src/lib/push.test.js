const { describe, it, mock } = require('node:test');
const assert = require('node:assert');
const db = require('../config/db');

const calls = [];
mock.method(db, 'query', async (sql, params) => {
  calls.push({ sql, params });
  if (/SELECT token FROM staff_push_tokens/.test(sql)) return { rows: [{ token: 'ExponentPushToken[aaa]' }, { token: 'ExponentPushToken[bbb]' }] };
  return { rows: [] };
});
const { isPushToken, messagesFor, deliver } = require('./push');
const { dueStage } = require('./shiftReminders');

describe('Staff push notifications', () => {
  it('accepts only Expo push tokens', () => {
    assert.equal(isPushToken('ExponentPushToken[abc_DEF-1]'), true);
    assert.equal(isPushToken('ExpoPushToken[abc]'), true);
    assert.equal(isPushToken('https://evil.example/x'), false);
    assert.equal(isPushToken(''), false);
  });

  it('builds one message per phone, with the notification data', async () => {
    const msgs = await messagesFor([7, 7, 'x'], { title: 'New booking', body: 'GAIA 3BR', data: { type: 'new_booking' } });
    assert.equal(msgs.length, 2);
    assert.deepEqual(msgs[0], { to: 'ExponentPushToken[aaa]', title: 'New booking', body: 'GAIA 3BR', data: { type: 'new_booking' }, sound: 'default', channelId: 'default', priority: 'high' });
    assert.deepEqual(calls.at(-1).params, [[7]]);
  });

  it('removes phones Expo says are no longer registered', async () => {
    const fetchImpl = async () => ({ json: async () => ({ data: [{ status: 'ok' }, { status: 'error', details: { error: 'DeviceNotRegistered' } }] }) });
    await deliver([{ to: 'ExponentPushToken[aaa]' }, { to: 'ExponentPushToken[bbb]' }], fetchImpl);
    const del = calls.find((c) => /DELETE FROM staff_push_tokens/.test(c.sql));
    assert.deepEqual(del.params, [['ExponentPushToken[bbb]']]);
  });

  it('reminds 15 minutes before the shift and again at the start, once each', () => {
    const start = 11 * 60;
    assert.equal(dueStage(start, start - 16), 0);
    assert.equal(dueStage(start, start - 15), 1);
    assert.equal(dueStage(start, start - 6), 1);
    assert.equal(dueStage(start, start - 1), 0);
    assert.equal(dueStage(start, start), 2);
    assert.equal(dueStage(start, start + 9), 2);
    assert.equal(dueStage(start, start + 10), 0);
  });
});
