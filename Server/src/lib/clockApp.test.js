const { describe, it } = require('node:test');
const assert = require('node:assert');
const { isPhoneRequest, relyingParty } = require('../routes/pms/clock');

/** A minimal Express-like request: headers by lower-case name. */
const req = (headers) => ({ protocol: 'https', get: (k) => headers[String(k).toLowerCase()] });
const IPHONE_SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15';

describe('Clock-in from the Soul app', () => {
  it('treats the app on iPhone and Android as a phone', () => {
    assert.equal(isPhoneRequest(req({ 'x-soul-client': 'app', 'user-agent': 'Soul/1 CFNetwork/1568 Darwin/24.0.0' })), true);
    assert.equal(isPhoneRequest(req({ 'x-soul-client': 'app', 'user-agent': 'okhttp/4.12.0' })), true);
  });

  it('still refuses desktops, even with the app header', () => {
    assert.equal(isPhoneRequest(req({ 'x-soul-client': 'app', 'user-agent': MAC })), false);
    assert.equal(isPhoneRequest(req({ 'user-agent': MAC })), false);
    assert.equal(isPhoneRequest(req({ 'user-agent': 'okhttp/4.12.0' })), false);
  });

  it('keeps the website rules for browsers', () => {
    assert.equal(isPhoneRequest(req({ 'user-agent': IPHONE_SAFARI })), true);
  });

  it('gives the app the website domain as its passkey domain, plus Android key hashes', () => {
    process.env.ANDROID_APK_KEY_HASHES = 'abc123';
    delete process.env.WEBAUTHN_RP_ID;
    const rp = relyingParty(req({ 'x-soul-client': 'app', host: 'soulhospitality.co' }));
    assert.equal(rp.rpID, 'soulhospitality.co');
    for (const o of ['https://soulhospitality.co', 'https://www.soulhospitality.co', 'android:apk-key-hash:abc123']) assert.ok(rp.origin.includes(o), o);
    delete process.env.ANDROID_APK_KEY_HASHES;
  });

  it('refuses a request with no browser origin that is not the app', () => {
    assert.throws(() => relyingParty(req({ host: 'soulhospitality.co' })), /Open the clock-in page/);
  });
});

describe('Android app passkeys', () => {
  it('accepts the Soul Android app (signing key in config/appLinks.js) without any setting', () => {
    delete process.env.ANDROID_APK_KEY_HASHES;
    const rp = relyingParty(req({ 'x-soul-client': 'app', host: 'soulhospitality.co' }));
    assert.ok(rp.origin.includes('android:apk-key-hash:hJUKqxynVYppHjpn3FcB7MatcJcpvuubqs08Sz_M6_s'));
  });
});
