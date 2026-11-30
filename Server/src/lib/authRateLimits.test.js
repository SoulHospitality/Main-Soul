const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-rate-limit-tests-0123456789';
const { createApp } = require('../app');
const { SIGN_UP_LIMIT, REFRESH_LIMIT } = require('./authRateLimits');

// Both endpoints answer these bodies without touching the database:
// sign-up without a password → 400, refresh with a malformed token → 401.
async function hit(base, path, body, ip) {
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

describe('guest auth rate limits', () => {
  let server;
  let base;
  before(async () => {
    server = createApp().listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => server.close());

  it('lets legitimate sign-up requests through up to the limit, then answers 429', async () => {
    const ip = '203.0.113.10';
    for (let i = 0; i < SIGN_UP_LIMIT; i++) {
      const r = await hit(base, '/api/auth/sign-up', { email: `a${i}@example.com` }, ip);
      assert.equal(r.status, 400, `request ${i + 1} should reach the route`);
    }
    const blocked = await hit(base, '/api/auth/sign-up', { email: 'x@example.com' }, ip);
    assert.equal(blocked.status, 429);
    assert.match(blocked.body.error, /Too many sign-up attempts/);
  });

  it('lets legitimate refresh requests through up to the limit, then answers 429', async () => {
    const ip = '203.0.113.20';
    for (let i = 0; i < REFRESH_LIMIT; i++) {
      const r = await hit(base, '/api/auth/refresh', { refreshToken: 'not-a-token' }, ip);
      assert.equal(r.status, 401, `request ${i + 1} should reach the route`);
    }
    const blocked = await hit(base, '/api/auth/refresh', { refreshToken: 'not-a-token' }, ip);
    assert.equal(blocked.status, 429);
    assert.match(blocked.body.error, /Too many session refreshes/);
  });

  it('counts each visitor separately', async () => {
    const r = await hit(base, '/api/auth/refresh', { refreshToken: 'not-a-token' }, '203.0.113.99');
    assert.equal(r.status, 401);
  });

  it('keeps sign-up, refresh and login budgets apart', async () => {
    const ip = '203.0.113.30';
    for (let i = 0; i < SIGN_UP_LIMIT + 1; i++) await hit(base, '/api/auth/sign-up', { email: 'b@example.com' }, ip);
    const refresh = await hit(base, '/api/auth/refresh', { refreshToken: 'not-a-token' }, ip);
    assert.equal(refresh.status, 401, 'a blocked sign-up must not block refresh');
    const login = await hit(base, '/api/auth/sign-in', {}, ip);
    assert.notEqual(login.status, 429, 'a blocked sign-up must not block sign-in');
  });
});
