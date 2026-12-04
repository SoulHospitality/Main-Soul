/**
 * Staff push notifications through Expo's push service (https://exp.host/--/api/v2/push/send), over HTTPS with
 * no extra library. Phones register their Expo push token (staff_push_tokens); a token Expo reports as no longer
 * registered is removed. Sending never throws: a failed push must not break the action that caused it.
 */
const { query } = require('../config/db');

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const TOKEN_RE = /^(Exponent|Expo)PushToken\[[A-Za-z0-9_-]+\]$/;

function isPushToken(token) {
  return typeof token === 'string' && TOKEN_RE.test(token);
}

/** Expo push messages for these people's phones (one per phone). */
async function messagesFor(userIds, { title, body, data }) {
  const ids = [...new Set((userIds || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (!ids.length) return [];
  const { rows } = await query(`SELECT token FROM staff_push_tokens WHERE staff_user_id = ANY($1::int[])`, [ids]);
  return rows.map((r) => ({
    to: r.token,
    title: String(title || '').slice(0, 120),
    body: String(body || '').slice(0, 300),
    data: data || {},
    sound: 'default',
    channelId: 'default',
    priority: 'high',
  }));
}

async function deliver(messages, fetchImpl = globalThis.fetch) {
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
    if (gone.length) await query(`DELETE FROM staff_push_tokens WHERE token = ANY($1::text[])`, [gone]);
  }
}

/** Push to these staff members' phones. Fire and forget. */
function pushToStaff(userIds, message) {
  messagesFor(userIds, message)
    .then((messages) => (messages.length ? deliver(messages) : null))
    .catch((err) => {
      if (err.code !== '42P01') console.warn('[push] send failed:', err.message);
    });
}

module.exports = { isPushToken, messagesFor, deliver, pushToStaff, EXPO_PUSH_URL };
