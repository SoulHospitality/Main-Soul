/**
 * POST /api/id-check: signed-in guests check an ID photo before booking (website and app).
 * The photo is held in memory for the check only; it is not stored. See lib/idPhotoCheck.js (fail-open).
 */
const express = require('express');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const { authGuest } = require('../middleware/auth');
const { checkIdPhoto, NOT_ID_MESSAGE } = require('../lib/idPhotoCheck');

const router = express.Router();
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many photo checks. Try again in a few minutes.' },
});
const photo = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 1 },
  fileFilter(_req, file, cb) {
    const mime = String(file.mimetype || '').toLowerCase();
    if (mime.startsWith('image/') || mime === 'application/pdf') return cb(null, true);
    return cb(Object.assign(new Error('Only image or PDF uploads are allowed'), { status: 400 }));
  },
}).single('photo');

router.post('/', limiter, authGuest, (req, res, next) => {
  photo(req, res, async (uploadErr) => {
    if (uploadErr) return res.status(400).json({ error: uploadErr.message || 'Upload failed' });
    if (!req.file) return res.status(400).json({ error: 'Choose a photo of your ID or passport.' });
    try {
      const result = await checkIdPhoto(req.file);
      const ok = !(result.checked && result.isId === false);
      res.json({ ok, checked: result.checked, message: ok ? null : NOT_ID_MESSAGE });
    } catch (e) {
      next(e);
    }
  });
});

module.exports = router;
