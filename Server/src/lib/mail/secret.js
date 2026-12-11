/**
 * Encryption of saved mailbox passwords (AES-256-GCM) and signed, short-lived attachment links.
 * The key is derived from MAIL_SECRET_KEY, else the existing INBOX_TOKEN_KEY / JWT_SECRET, with its own salt.
 * If that secret is ever rotated, saved passwords can no longer be read and staff re-enter them.
 */
const crypto = require('crypto');

function baseSecret() {
  const secret = process.env.MAIL_SECRET_KEY || process.env.INBOX_TOKEN_KEY || process.env.JWT_SECRET;
  if (secret) return secret;
  if (process.env.NODE_ENV === 'production') throw new Error('Mail encryption key is not configured');
  return 'dev-only-mail-key';
}

let cached = null;
function keys() {
  const secret = baseSecret();
  if (!cached || cached.secret !== secret) {
    cached = {
      secret,
      enc: crypto.scryptSync(secret, 'soul-staff-mail-password', 32),
      sign: crypto.scryptSync(secret, 'soul-staff-mail-link', 32),
    };
  }
  return cached;
}

function encryptSecret(plaintext) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keys().enc, iv);
  const enc = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  return ['v1', iv, cipher.getAuthTag(), enc].map((b) => (typeof b === 'string' ? b : b.toString('base64'))).join('.');
}

function decryptSecret(payload) {
  const [version, iv, tag, enc] = String(payload || '').split('.');
  if (version !== 'v1' || !iv || !tag || !enc) throw new Error('Unreadable saved password');
  const decipher = crypto.createDecipheriv('aes-256-gcm', keys().enc, Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(enc, 'base64')), decipher.final()]).toString('utf8');
}

/** A link token for one attachment of one message, valid for `ttlSeconds`. */
function signAttachmentToken({ staffId, uid, index }, ttlSeconds = 120, now = Date.now()) {
  const body = Buffer.from(JSON.stringify({ s: staffId, u: uid, i: index, e: Math.floor(now / 1000) + ttlSeconds })).toString('base64url');
  const mac = crypto.createHmac('sha256', keys().sign).update(body).digest('base64url');
  return `${body}.${mac}`;
}

/** Returns { staffId, uid, index } or null when the token is forged or expired. */
function verifyAttachmentToken(token, now = Date.now()) {
  const [body, mac] = String(token || '').split('.');
  if (!body || !mac) return null;
  const expected = crypto.createHmac('sha256', keys().sign).update(body).digest();
  const given = Buffer.from(mac, 'base64url');
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  let data;
  try {
    data = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!data || typeof data.e !== 'number' || data.e < Math.floor(now / 1000)) return null;
  if (!Number.isInteger(data.s) || !Number.isInteger(data.u) || !Number.isInteger(data.i)) return null;
  return { staffId: data.s, uid: data.u, index: data.i };
}

module.exports = { encryptSecret, decryptSecret, signAttachmentToken, verifyAttachmentToken };
