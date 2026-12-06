/**
 * Guest notifications (signed-in guests only): the phone registers for push, and the app's notification list.
 * Every query is scoped to the signed-in guest (req.guest.id).
 */
const express = require('express');
const { query } = require('../config/db');
const { authGuest } = require('../middleware/auth');
const { isPushToken } = require('../lib/push');

const router = express.Router();
router.use(authGuest);

router.post('/push-tokens', async (req, res, next) => {
  try {
    const token = String(req.body?.token || '');
    if (!isPushToken(token)) return res.status(400).json({ error: 'Not a push token' });
    const platform = ['ios', 'android'].includes(req.body?.platform) ? req.body.platform : null;
    await query(
      `INSERT INTO guest_push_tokens (profile_id, token, platform)
       VALUES ($1, $2, $3)
       ON CONFLICT (token) DO UPDATE SET profile_id = EXCLUDED.profile_id, platform = EXCLUDED.platform, last_seen_at = now()`,
      [req.guest.id, token, platform]
    );
    // The same phone can't stay registered for a staff account at the same time.
    await query(`DELETE FROM staff_push_tokens WHERE token = $1`, [token]).catch(() => {});
    res.status(201).json({ ok: true });
  } catch (e) {
    next(e);
  }
});

router.delete('/push-tokens', async (req, res, next) => {
  try {
    const token = String(req.body?.token || req.query?.token || '');
    if (!isPushToken(token)) return res.status(400).json({ error: 'Not a push token' });
    await query(`DELETE FROM guest_push_tokens WHERE token = $1 AND profile_id = $2`, [token, req.guest.id]);
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

// Soul Points: balance, its EGP value at today's rate, and the history.
router.get('/points', async (req, res, next) => {
  try {
    const { pointsSummary } = require('../lib/soulPoints');
    res.json(await pointsSummary(req.guest.id));
  } catch (e) {
    next(e);
  }
});

router.get('/', async (req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT id, type, title, body, booking_id, read_at, created_at
         FROM guest_notifications
        WHERE profile_id = $1
        ORDER BY created_at DESC
        LIMIT 100`,
      [req.guest.id]
    );
    res.json({ items: rows, unread: rows.filter((r) => !r.read_at).length });
  } catch (e) {
    next(e);
  }
});

router.post('/read-all', async (req, res, next) => {
  try {
    await query(`UPDATE guest_notifications SET read_at = now() WHERE profile_id = $1 AND read_at IS NULL`, [req.guest.id]);
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

router.post('/:id/read', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Bad id' });
    await query(`UPDATE guest_notifications SET read_at = COALESCE(read_at, now()) WHERE id = $1 AND profile_id = $2`, [id, req.guest.id]);
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

module.exports = router;
