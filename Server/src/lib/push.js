/**
 * Push notifications through Expo's push service (https://exp.host/--/api/v2/push/send), over HTTPS with
 * no extra library. Phones register their Expo push token (staff_push_tokens for staff, guest_push_tokens for
 * guests); a token Expo reports as no longer registered is removed. Sending never throws: a failed push must
 * not break the action that caused it.
 *
 * Urgent messages go to the app's "urgent" Android channel (loud, vibrates, max importance) and are marked
 * time-sensitive on iPhone. Everything else uses the normal "default" channel.
 */
const { query } = require('../config/db');

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const TOKEN_RE = /^(Exponent|Expo)PushToken\[[A-Za-z0-9_-]+\]$/;
const TABLES = {
  staff: { table: 'staff_push_tokens', column: 'staff_user_id', cast: 'int[]' },
  guest: { table: 'guest_push_tokens', column: 'profile_id', cast: 'uuid[]' },
};
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isPushToken(token) {
  return typeof token === 'string' && TOKEN_RE.test(token);
}

function cleanIds(ids, audience) {
  const list = (ids || []).filter((v) => v != null);
  const clean =
    audience === 'guest'
      ? list.map(String).filter((v) => UUID_RE.test(v))
      : list.map(Number).filter((n) => Number.isInteger(n) && n > 0);
  return [...new Set(clean)];
}

function messageFor(token, { title, body, data, urgent }) {
  const msg = {
    to: token,
    title: String(title || '').slice(0, 120),
    body: String(body || '').slice(0, 300),
    data: data || {},
    sound: 'default',
    channelId: urgent ? 'urgent' : 'default',
    priority: 'high',
  };
  if (urgent) msg.interruptionLevel = 'time-sensitive';
  return msg;
}

/** Expo push messages for these people's phones (one per phone). */
async function messagesFor(userIds, message, audience = 'staff') {
  const ids = cleanIds(userIds, audience);
  if (!ids.length) return [];
  const { table, column, cast } = TABLES[audience];
  const { rows } = await query(`SELECT token FROM ${table} WHERE ${column} = ANY($1::${cast})`, [ids]);
  return rows.map((r) => messageFor(r.token, message));
}

async function deliver(messages, fetchImpl = globalThis.fetch, audience = 'staff') {
  const { table } = TABLES[audience];
  for (let i = 0; i < messages.length; i += 100) {
    const chunk = messages.slice(i, i + 100);
    const res = await fetchImpl(EXPO_PUSH_URL, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(chunk),
    });
    const json = await res.json().catch(() => ({}));
    const tickets = Array.isArray(json?.data) ? json.data : [];
    const gone = tickets
      .map((t, k) => (t?.status === 'error' && t?.details?.error === 'DeviceNotRegistered' ? chunk[k]?.to : null))
      .filter(Boolean);
    if (gone.length) await query(`DELETE FROM ${table} WHERE token = ANY($1::text[])`, [gone]);
  }
}

function send(ids, message, audience) {
  messagesFor(ids, message, audience)
    .then((messages) => (messages.length ? deliver(messages, globalThis.fetch, audience) : null))
    .catch((err) => {
      if (err.code !== '42P01') console.warn('[push] send failed:', err.message);
    });
}

/** Push to these staff members' phones. Fire and forget. `urgent: true` uses the loud channel. */
function pushToStaff(userIds, message) {
  send(userIds, message, 'staff');
}

/** Push to these guests' phones (profile ids). Fire and forget. */
function pushToGuests(profileIds, message) {
  send(profileIds, message, 'guest');
}

module.exports = { isPushToken, messagesFor, messageFor, deliver, pushToStaff, pushToGuests, EXPO_PUSH_URL };
