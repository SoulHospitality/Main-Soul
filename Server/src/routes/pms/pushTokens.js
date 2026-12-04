/** Staff phones register for push notifications here (the signed-in person only). */
const express = require('express');
const { query } = require('../../config/db');
const { isPushToken } = require('../../lib/push');

const router = express.Router();

router.post('/push-tokens', async (req, res, next) => {
  try {
    const token = String(req.body?.token || '');
    if (!isPushToken(token)) return res.status(400).json({ error: 'Not a push token' });
    const platform = ['ios', 'android'].includes(req.body?.platform) ? req.body.platform : null;
    await query(
      `INSERT INTO staff_push_tokens (staff_user_id, token, platform)
       VALUES ($1, $2, $3)
       ON CONFLICT (token) DO UPDATE SET staff_user_id = EXCLUDED.staff_user_id, platform = EXCLUDED.platform, last_seen_at = now()`,
      [req.user.id, token, platform]
    );
    // The same phone can't stay registered for a guest account at the same time.
    await query(`DELETE FROM guest_push_tokens WHERE token = $1`, [token]).catch(() => {});
    res.status(201).json({ ok: true });
  } catch (e) {
    next(e);
  }
});

router.delete('/push-tokens', async (req, res, next) => {
  try {
    const token = String(req.body?.token || req.query?.token || '');
    if (!isPushToken(token)) return res.status(400).json({ error: 'Not a push token' });
    await query(`DELETE FROM staff_push_tokens WHERE token = $1 AND staff_user_id = $2`, [token, req.user.id]);
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

module.exports = router;
