const test = require('node:test');
const assert = require('node:assert/strict');
const { bookingEmail, bookingReference } = require('./bookingEmailHtml');

const booking = {
  id: '3f2a9c1e-1111-2222-3333-444455556666',
  guest_name: 'Mona <script>alert(1)</script> Adel',
  guest_email: 'mona@example.test',
  listing_title: 'Sea View Chalet',
  checkin: '2026-12-20',
  checkout: '2026-12-23',
  guests: 4,
  total_egp: 18000,
  payment_method: 'instapay',
  payment_status: 'pending',
};
const unit = { project: 'Hacienda Bay', area: 'North Coast', cover_url: 'https://res.cloudinary.com/x/cover.jpg' };

test('reference is SOUL- and the first 8 id characters', () => {
  assert.equal(bookingReference(booking), 'SOUL-3F2A9C1E');
  assert.equal(bookingReference({}), 'SOUL-PENDING');
});

test('received email: subject, details, InstaPay deposit note, both languages', () => {
  const { subject, html, text } = bookingEmail('received', booking, unit);
  assert.match(subject, /We received your booking request · Sea View Chalet · SOUL-3F2A9C1E/);
  assert.match(html, /Request received/);
  assert.match(html, /50% deposit by InstaPay/);
  assert.match(html, /3 nights · 4 guests/);
  assert.match(html, /EGP 18,000/);
  assert.match(html, /Hacienda Bay · North Coast/);
  assert.match(html, /cover\.jpg/);
  assert.match(html, /dir="rtl"/);
  assert.match(html, /وصلنا طلب حجزك/);
  assert.match(text, /Check-in: .*from 3:00 PM/);
});

test('guest input is escaped', () => {
  const { html } = bookingEmail('received', { ...booking, guest_name: '<b>x</b>', listing_title: '<img src=x onerror=1>' }, unit);
  assert.ok(!html.includes('<img src=x'));
  assert.ok(!html.includes('<b>x</b>'));
  assert.match(html, /&lt;img src=x onerror=1&gt;/);
});

test('confirmed email shows paid and what is left', () => {
  const { subject, html } = bookingEmail('confirmed', { ...booking, amount_paid: 9000 }, unit);
  assert.match(subject, /Your stay is confirmed/);
  assert.match(html, /Confirmed/);
  assert.match(html, /Left to pay/);
  assert.match(html, /EGP 9,000/);
});

test('card paid and points: right wording, no http images', () => {
  const { html } = bookingEmail(
    'received',
    { ...booking, payment_method: 'paymob_card', payment_status: 'paid', points_discount_egp: 500 },
    { ...unit, cover_url: 'http://insecure/cover.jpg' }
  );
  assert.match(html, /Paid · awaiting confirmation/);
  assert.match(html, /Soul Points discount/);
  assert.ok(!html.includes('http://insecure'));
});
