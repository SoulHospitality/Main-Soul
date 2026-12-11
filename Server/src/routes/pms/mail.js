/**
 * Staff mail: every staff member (not property owners) can connect their own mailbox and read / send mail.
 * Each person only ever reaches their own mailbox: the account is always looked up by req.user.id.
 */
const express = require('express');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const { query } = require('../../config/db');
const { cleanMailSettings, cleanOutgoing } = require('../../lib/mail/settings');
const { encryptSecret, decryptSecret, signAttachmentToken } = require('../../lib/mail/secret');
const mailbox = require('../../lib/mail/mailbox');
const { logAudit } = require('../../lib/audit');

const router = express.Router();

const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_ATTACHMENT_BYTES, files: 10, fields: 20, fieldSize: 200 * 1024 },
});

function limiter(name, limit, windowMs, message) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => `mail-${name}:${req.user?.id || 'anon'}`,
    message: { error: message },
  });
}
const settingsLimiter = limiter('settings', 10, 15 * 60 * 1000, 'Too many attempts. Wait 15 minutes and try again.');
const sendLimiter = limiter('send', 60, 60 * 60 * 1000, 'You have sent a lot of emails in the last hour. Wait a while and try again.');
const readLimiter = limiter('read', 120, 60 * 1000, 'Too many requests. Wait a minute.');

router.use('/mail', (req, res, next) => {
  if (!req.user || req.user.role === 'owner') return res.status(403).json({ error: 'Mail is for staff only.' });
  next();
});

const PUBLIC_FIELDS = `email, display_name, username, imap_host, imap_port, imap_security, smtp_host, smtp_port,
  smtp_security, notify, unread_count, last_checked_at, last_error, last_error_at, updated_at`;

async function accountFor(staffId) {
  const { rows } = await query('SELECT * FROM staff_mail_accounts WHERE staff_id = $1', [staffId]);
  return rows[0] || null;
}

async function requireAccount(req) {
  const account = await accountFor(req.user.id);
  if (!account) throw Object.assign(new Error('Connect your mailbox first.'), { status: 409, code: 'NO_MAILBOX' });
  return account;
}

function parseUid(value) {
  const uid = Number(value);
  if (!Number.isInteger(uid) || uid < 1 || uid > 4294967295) throw Object.assign(new Error('Invalid email id'), { status: 400 });
  return uid;
}

function wrap(fn) {
  return (req, res, next) => fn(req, res).catch((err) => {
    if (err.status && err.status < 600) return res.status(err.status).json({ error: err.message, code: err.code });
    next(err);
  });
}

router.get('/mail/account', wrap(async (req, res) => {
  const { rows } = await query(`SELECT ${PUBLIC_FIELDS} FROM staff_mail_accounts WHERE staff_id = $1`, [req.user.id]);
  res.json({ account: rows[0] || null });
}));

router.put('/mail/account', settingsLimiter, express.json({ limit: '20kb' }), wrap(async (req, res) => {
  const existing = await accountFor(req.user.id);
  const settings = cleanMailSettings(req.body, existing);
  let password = settings.password;
  if (!password) {
    // The saved password is only ever sent back to the same servers and username it was saved for.
    const moved = ['username', 'imap_host', 'imap_port', 'smtp_host', 'smtp_port'].some((k) => String(existing[k]) !== String(settings[k]));
    if (moved) return res.status(400).json({ error: 'Enter your password again to change the servers or username.' });
    try {
      password = decryptSecret(existing.password_enc);
    } catch {
      return res.status(400).json({ error: 'Enter your password again.' });
    }
  }
  await mailbox.testAccount(settings, password);
  const { rows } = await query(
    `INSERT INTO staff_mail_accounts (staff_id, email, display_name, username, password_enc, imap_host, imap_port,
            imap_security, smtp_host, smtp_port, smtp_security, notify)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     ON CONFLICT (staff_id) DO UPDATE SET
       email = EXCLUDED.email, display_name = EXCLUDED.display_name, username = EXCLUDED.username,
       password_enc = EXCLUDED.password_enc, imap_host = EXCLUDED.imap_host, imap_port = EXCLUDED.imap_port,
       imap_security = EXCLUDED.imap_security, smtp_host = EXCLUDED.smtp_host, smtp_port = EXCLUDED.smtp_port,
       smtp_security = EXCLUDED.smtp_security, notify = EXCLUDED.notify,
       last_uid = NULL, uid_validity = NULL, last_error = NULL, last_error_at = NULL, updated_at = now()
     RETURNING ${PUBLIC_FIELDS}`,
    [req.user.id, settings.email, settings.display_name, settings.username, encryptSecret(password),
      settings.imap_host, settings.imap_port, settings.imap_security, settings.smtp_host, settings.smtp_port,
      settings.smtp_security, settings.notify]
  );
  mailbox.dropConnection(req.user.id);
  logAudit({ userId: req.user.id, action: existing ? 'MAIL_ACCOUNT_UPDATE' : 'MAIL_ACCOUNT_CONNECT', entityType: 'staff_mail_account', entityId: req.user.id, details: { email: settings.email, imap_host: settings.imap_host, smtp_host: settings.smtp_host } });
  res.json({ account: rows[0] });
}));

router.patch('/mail/account', express.json({ limit: '2kb' }), wrap(async (req, res) => {
  if (typeof req.body?.notify !== 'boolean') return res.status(400).json({ error: 'Nothing to change.' });
  const { rows } = await query(
    `UPDATE staff_mail_accounts SET notify = $2 WHERE staff_id = $1 RETURNING ${PUBLIC_FIELDS}`,
    [req.user.id, req.body.notify]
  );
  if (!rows[0]) return res.status(404).json({ error: 'No mailbox connected.' });
  res.json({ account: rows[0] });
}));

router.delete('/mail/account', wrap(async (req, res) => {
  const { rowCount } = await query('DELETE FROM staff_mail_accounts WHERE staff_id = $1', [req.user.id]);
  mailbox.dropConnection(req.user.id);
  if (rowCount) logAudit({ userId: req.user.id, action: 'MAIL_ACCOUNT_DISCONNECT', entityType: 'staff_mail_account', entityId: req.user.id });
  res.json({ ok: true });
}));

router.get('/mail/messages', readLimiter, wrap(async (req, res) => {
  const account = await requireAccount(req);
  const page = Math.min(Math.max(Number.parseInt(req.query.page, 10) || 0, 0), 400);
  const result = await mailbox.listInbox(account, page);
  res.json({ ...result, page_size: mailbox.PAGE_SIZE });
}));

router.get('/mail/unread', readLimiter, wrap(async (req, res) => {
  const { rows } = await query('SELECT unread_count FROM staff_mail_accounts WHERE staff_id = $1', [req.user.id]);
  res.json({ connected: Boolean(rows[0]), unread: rows[0]?.unread_count || 0 });
}));

router.get('/mail/messages/:uid', readLimiter, wrap(async (req, res) => {
  const account = await requireAccount(req);
  const message = await mailbox.readMessage(account, parseUid(req.params.uid));
  res.set('Cache-Control', 'no-store');
  res.json({ message });
}));

// Attachments are fetched through a short-lived signed link, so the phone and the browser can open them
// without putting the login token in a URL.
router.post('/mail/messages/:uid/attachments/:index/link', readLimiter, wrap(async (req, res) => {
  await requireAccount(req);
  const index = Number(req.params.index);
  if (!Number.isInteger(index) || index < 0 || index > 500) return res.status(400).json({ error: 'Invalid attachment' });
  const token = signAttachmentToken({ staffId: req.user.id, uid: parseUid(req.params.uid), index });
  res.json({ url: `/api/mail-files/${token}` });
}));

router.post('/mail/send', sendLimiter, upload.array('attachments', 10), wrap(async (req, res) => {
  const account = await requireAccount(req);
  const files = req.files || [];
  if (files.reduce((n, f) => n + f.size, 0) > MAX_ATTACHMENT_BYTES) {
    return res.status(413).json({ error: 'Attachments are too large (15 MB in total at most).' });
  }
  const out = cleanOutgoing(req.body);
  const result = await mailbox.sendMessage(account, out, files);
  logAudit({ userId: req.user.id, action: 'MAIL_SENT', entityType: 'staff_mail_account', entityId: req.user.id, details: { recipients: out.to.length + out.cc.length + out.bcc.length, attachments: files.length } });
  res.json(result);
}));

router.use('/mail', (err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    const tooBig = err.code === 'LIMIT_FILE_SIZE';
    return res.status(tooBig ? 413 : 400).json({ error: tooBig ? 'An attachment is too large (15 MB at most).' : 'Too many attachments (10 at most).' });
  }
  next(err);
});

module.exports = router;
