/**
 * Card payments started in the mobile app (Paymob). After paying, Paymob sends the guest's browser to
 * GET /api/payments/paymob-callback; for app sessions that redirect goes back into the app with only the order id.
 * The app then asks GET /api/bookings/card-sessions/:merchantOrderId for the real status, which only the
 * signed webhook (POST /api/payments/paymob-webhook) can set. The `success` query flag is never trusted.
 */
const APP_RETURN_URL = 'soulhospitality://payment-result';

function payloadOf(session) {
  const raw = session?.payload;
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw) || {};
  } catch {
    return {};
  }
}

function callbackRedirect({ session, success, frontend }) {
  if (session && payloadOf(session).return_to === 'app') {
    return `${APP_RETURN_URL}?order=${encodeURIComponent(session.merchant_order_id)}`;
  }
  return `${frontend}/checkout/payment/callback?status=${success ? 'success' : 'failed'}`;
}

/** The status a signed-in guest may see for their own card session, or null when it isn't theirs. */
function sessionStatusFor(session, guest) {
  if (!session || !guest) return null;
  const p = payloadOf(session);
  const email = String(guest.email || '').trim().toLowerCase();
  const owns = (p.user_id && String(p.user_id) === String(guest.id)) || (email && String(p.guest_email || '').trim().toLowerCase() === email);
  if (!owns) return null;
  const status = ['pending', 'paid', 'failed'].includes(session.status) ? session.status : 'pending';
  const view = { status, booking_id: status === 'paid' ? session.booking_id ?? null : null };
  // The amount Paymob charged, for the website's Purchase conversion event; only once the webhook confirmed it.
  const cents = Number(session.amount_cents);
  if (status === 'paid' && session.amount_cents != null && Number.isFinite(cents) && cents > 0) view.amount_egp = cents / 100;
  return view;
}

module.exports = { APP_RETURN_URL, callbackRedirect, sessionStatusFor };
