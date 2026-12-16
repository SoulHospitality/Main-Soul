const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { APP_RETURN_URL, callbackRedirect, sessionStatusFor } = require('./cardReturn');

const FRONTEND = 'https://soulhospitality.co';

describe('Paymob return to the mobile app', () => {
  it('sends sessions started in the app back to the app, with only the order id', () => {
    const session = { merchant_order_id: 'SOUL-123', payload: { return_to: 'app' } };
    assert.equal(callbackRedirect({ session, success: true, frontend: FRONTEND }), `${APP_RETURN_URL}?order=SOUL-123`);
    // The app never receives Paymob's success flag: it asks the server for the real status.
    assert.equal(callbackRedirect({ session, success: false, frontend: FRONTEND }), `${APP_RETURN_URL}?order=SOUL-123`);
  });

  it('keeps the website redirect for website sessions and unknown orders', () => {
    const web = { merchant_order_id: 'SOUL-9', payload: {} };
    assert.equal(callbackRedirect({ session: web, success: true, frontend: FRONTEND }), `${FRONTEND}/checkout/payment/callback?status=success`);
    assert.equal(callbackRedirect({ session: null, success: false, frontend: FRONTEND }), `${FRONTEND}/checkout/payment/callback?status=failed`);
  });

  it('reads payload stored as JSON text too', () => {
    const session = { merchant_order_id: 'SOUL-7', payload: JSON.stringify({ return_to: 'app' }) };
    assert.equal(callbackRedirect({ session, success: true, frontend: FRONTEND }), `${APP_RETURN_URL}?order=SOUL-7`);
  });

  it('shows a session only to the guest who started it', () => {
    const session = { status: 'paid', booking_id: 41, payload: { user_id: 'g1', guest_email: 'Guest@X.co' } };
    assert.deepEqual(sessionStatusFor(session, { id: 'g1', email: 'other@x.co' }), { status: 'paid', booking_id: 41 });
    assert.deepEqual(sessionStatusFor(session, { id: 'g2', email: 'guest@x.co' }), { status: 'paid', booking_id: 41 });
    assert.equal(sessionStatusFor(session, { id: 'g3', email: 'someone@x.co' }), null);
    assert.equal(sessionStatusFor(null, { id: 'g1', email: 'guest@x.co' }), null);
  });

  it('reports only pending, paid or failed, and no booking until paid', () => {
    const mine = { id: 'g1', email: 'g@x.co' };
    assert.deepEqual(sessionStatusFor({ status: 'pending', booking_id: null, payload: { user_id: 'g1' } }, mine), { status: 'pending', booking_id: null });
    assert.deepEqual(sessionStatusFor({ status: 'weird', booking_id: 5, payload: { user_id: 'g1' } }, mine), { status: 'pending', booking_id: null });
  });
  it('gives the amount actually paid only once the webhook marked it paid', () => {
    const mine = { id: 'g1', email: 'g@x.co' };
    assert.deepEqual(sessionStatusFor({ status: 'paid', booking_id: 9, amount_cents: 1250050, payload: { user_id: 'g1' } }, mine), { status: 'paid', booking_id: 9, amount_egp: 12500.5 });
    assert.deepEqual(sessionStatusFor({ status: 'pending', booking_id: null, amount_cents: 1250050, payload: { user_id: 'g1' } }, mine), { status: 'pending', booking_id: null });
    assert.deepEqual(sessionStatusFor({ status: 'paid', booking_id: 9, amount_cents: null, payload: { user_id: 'g1' } }, mine), { status: 'paid', booking_id: 9 });
  });
});
