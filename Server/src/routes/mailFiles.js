/**
 * Downloads one mail attachment through a signed link that is valid for 2 minutes (see POST
 * /api/pms/mail/messages/:uid/attachments/:index/link). Always served as a download, never shown inline,
 * so an attached HTML or SVG file can't run on our site.
 */
const express = require('express');
const rateLimit = require('express-rate-limit');
const { query } = require('../config/db');
const { verifyAttachmentToken } = require('../lib/mail/secret');
const { readAttachment } = require('../lib/mail/mailbox');

const router = express.Router();

router.use(rateLimit({ windowMs: 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false }));

function safeFilename(name) {
  const clean = String(name || 'attachment').replace(/[\r\n"\\/]/g, '_').replace(/[^\x20-\x7e]/g, '_').slice(0, 150);
  return clean.trim() || 'attachment';
}

router.get('/:token', async (req, res, next) => {
  try {
    const grant = verifyAttachmentToken(req.params.token);
    if (!grant) return res.status(410).json({ error: 'This download link has expired. Open the email again.' });
    const { rows } = await query(
      `SELECT a.* FROM staff_mail_accounts a JOIN staff_users u ON u.id = a.staff_id AND u.is_active::int = 1
        WHERE a.staff_id = $1 AND u.role <> 'owner'`,
      [grant.staffId]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Not found' });
    const file = await readAttachment(rows[0], grant.uid, grant.index);
    const name = file.filename || 'attachment';
    res.set({
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${safeFilename(name)}"; filename*=UTF-8''${encodeURIComponent(name.slice(0, 150))}`,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': 'private, no-store',
    });
    res.send(file.content);
  } catch (err) {
    if (err.status && err.status < 600) return res.status(err.status).json({ error: err.message });
    next(err);
  }
});

module.exports = router;
