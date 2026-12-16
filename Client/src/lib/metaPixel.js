/**
 * Meta Pixel conversion events for the guest website. The pixel itself is loaded in index.html
 * (never on /admin). Only booking amounts are sent: no names, phones or emails.
 */

const PURCHASE_KEY = 'soul_pixel_paymob_order';

function pixel() {
  if (typeof window === 'undefined' || typeof window.fbq !== 'function') return null;
  if (/^\/admin(\/|$)/.test(window.location.pathname)) return null;
  return window.fbq;
}

function egp(value) {
  const n = Math.round((Number(value) || 0) * 100) / 100;
  return n > 0 ? n : 0;
}

export function trackPageView() {
  try {
    pixel()?.('track', 'PageView');
  } catch {
    /* tracking must never break the site */
  }
}

/** Booking request submitted and accepted by the server. */
export function trackLead(total) {
  try {
    pixel()?.('track', 'Lead', { content_name: 'booking_request', value: egp(total), currency: 'EGP' });
  } catch {
    /* ignore */
  }
}

/**
 * A card payment the server confirmed as paid. The order id is sent as the event id so Meta
 * counts a purchase once even if the page is reloaded.
 */
export function trackPurchase(amountEgp, orderId) {
  try {
    const fbq = pixel();
    if (!fbq) return;
    const options = orderId ? { eventID: `purchase-${orderId}` } : undefined;
    fbq('track', 'Purchase', { value: egp(amountEgp), currency: 'EGP' }, options);
  } catch {
    /* ignore */
  }
}

/** Remember the Paymob order before leaving for Paymob, so the return page can confirm it. */
export function rememberPaymobOrder(orderId) {
  try {
    if (orderId) sessionStorage.setItem(PURCHASE_KEY, String(orderId));
  } catch {
    /* ignore */
  }
}

export function takePaymobOrder() {
  try {
    const id = sessionStorage.getItem(PURCHASE_KEY);
    return id || null;
  } catch {
    return null;
  }
}

export function forgetPaymobOrder() {
  try {
    sessionStorage.removeItem(PURCHASE_KEY);
  } catch {
    /* ignore */
  }
}
