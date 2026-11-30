const rateLimit = require('express-rate-limit');

/**
 * Stricter limits for the guest account endpoints that only had the general /api limit (800 / 15 min).
 * Per visitor IP (app.set('trust proxy', 1) gives the real address behind Railway), each with its own budget so a
 * blocked sign-up never blocks signing in or refreshing a session.
 */
const SIGN_UP_LIMIT = 10; // per hour: real people create one account
const REFRESH_LIMIT = 60; // per 15 min: an app refreshes about once a week; shared office/hotel Wi-Fi needs headroom

function limiter(windowMs, max, error) {
  return rateLimit({ windowMs, max, standardHeaders: true, legacyHeaders: false, message: { error } });
}

function guestSignUpLimiter() {
  return limiter(60 * 60 * 1000, SIGN_UP_LIMIT, 'Too many sign-up attempts. Try again later.');
}

function guestRefreshLimiter() {
  return limiter(15 * 60 * 1000, REFRESH_LIMIT, 'Too many session refreshes. Try again later.');
}

module.exports = { SIGN_UP_LIMIT, REFRESH_LIMIT, guestSignUpLimiter, guestRefreshLimiter };
