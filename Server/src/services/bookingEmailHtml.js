/**
 * Guest booking emails (English, then Arabic), built from email-safe HTML: tables and inline styles only.
 *  - "received": sent when a guest books on the website or in the app (request on hold, or card paid).
 *  - "confirmed": sent when the team accepts the booking.
 * Pure functions: no database, no sending. Everything that comes from the guest or the database is escaped.
 */

const BRAND = {
  ink: '#163D68',
  muted: '#52677E',
  line: '#DFE1E2',
  page: '#F4F1EC',
  card: '#FFFFFF',
  soft: '#F7F5F1',
  green: '#17663F',
  greenTint: '#E3F2EA',
  amber: '#8A5A00',
  amberTint: '#FBF0D9',
};
const PHONE = '01500009344';
const WHATSAPP = 'https://wa.me/201500009344';
const EMAIL = 'info@soulhospitality.co';

const site = () => String(process.env.FRONTEND_URL || 'https://soulhospitality.co').replace(/\/$/, '');
const esc = (v) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
const firstName = (name) => String(name || '').trim().split(/\s+/)[0] || '';
const money = (n) => `EGP ${Math.round(Number(n) || 0).toLocaleString('en-US')}`;
const moneyAr = (n) => `${Math.round(Number(n) || 0).toLocaleString('en-US')} ج.م`;

function bookingReference(bookingOrId) {
  const id = typeof bookingOrId === 'string' || typeof bookingOrId === 'number' ? bookingOrId : bookingOrId?.id;
  const raw = String(id || '').replace(/-/g, '').slice(0, 8).toUpperCase();
  return raw ? `SOUL-${raw}` : 'SOUL-PENDING';
}

function dayText(iso, locale) {
  const s = String(iso || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return '';
  return new Date(`${s}T12:00:00Z`).toLocaleDateString(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function nightsBetween(a, b) {
  const s = String(a || '').slice(0, 10);
  const e = String(b || '').slice(0, 10);
  if (!s || !e) return 0;
  return Math.max(0, Math.round((new Date(`${e}T00:00:00Z`) - new Date(`${s}T00:00:00Z`)) / 86400000));
}

function methodText(method, paymentStatus) {
  const m = String(method || '').toLowerCase();
  if (m === 'soul_points') return { en: 'Soul Points', ar: 'نقاط سول' };
  if (m.includes('paymob') || m.includes('card')) return { en: paymentStatus === 'paid' ? 'Card (paid)' : 'Card', ar: paymentStatus === 'paid' ? 'بطاقة (مدفوع)' : 'بطاقة' };
  if (m === 'instapay') return { en: 'InstaPay', ar: 'إنستاباي' };
  if (m === 'cash') return { en: 'Cash on arrival', ar: 'نقدًا عند الوصول' };
  return { en: m ? m.replace(/_/g, ' ') : '—', ar: m ? m.replace(/_/g, ' ') : '—' };
}

/** Facts shown in the email, worked out once for both languages. */
function bookingFacts(b, unit = {}) {
  const guests = Number(b.guests) || (Number(b.adults) || 0) + (Number(b.children) || 0) + (Number(b.nanny_count) || 0);
  const total = Number(b.total_egp) || 0;
  const paid = b.amount_paid != null ? Number(b.amount_paid) || 0 : b.payment_status === 'paid' ? total : null;
  return {
    reference: bookingReference(b),
    name: firstName(b.guest_name),
    title: b.listing_title || unit.title || 'Your Soul home',
    place: [unit.project || unit.compound, unit.area].filter(Boolean).join(' · '),
    photo: /^https:\/\//i.test(String(unit.cover_url || '')) ? unit.cover_url : null,
    checkin: b.checkin,
    checkout: b.checkout,
    nights: nightsBetween(b.checkin, b.checkout),
    guests,
    total,
    pointsDiscount: Number(b.points_discount_egp) || 0,
    paid,
    remaining: paid == null ? null : Math.max(0, total - paid),
    method: methodText(b.payment_method, b.payment_status),
    isInstapay: String(b.payment_method || '').toLowerCase() === 'instapay',
    isPaid: b.payment_status === 'paid',
  };
}

function row(label, value, { strong = false, rtl = false } = {}) {
  const align = rtl ? 'right' : 'left';
  const valueAlign = rtl ? 'left' : 'right';
  return `<tr>
    <td style="padding:10px 0;border-bottom:1px solid ${BRAND.line};font-size:14px;color:${BRAND.muted};text-align:${align}">${label}</td>
    <td style="padding:10px 0;border-bottom:1px solid ${BRAND.line};font-size:14px;color:${BRAND.ink};text-align:${valueAlign};font-weight:${strong ? 700 : 600}">${value}</td>
  </tr>`;
}

function pill(text, tone) {
  const fg = tone === 'green' ? BRAND.green : BRAND.amber;
  const bg = tone === 'green' ? BRAND.greenTint : BRAND.amberTint;
  return `<span style="display:inline-block;padding:6px 14px;border-radius:999px;background:${bg};color:${fg};font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase">${text}</span>`;
}

function button(href, label) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px auto 4px"><tr>
    <td style="border-radius:999px;background:${BRAND.ink}">
      <a href="${esc(href)}" style="display:inline-block;padding:14px 28px;font-size:15px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:999px">${label}</a>
    </td></tr></table>`;
}

/**
 * @param {'received' | 'confirmed'} kind
 * @param {object} booking bookings row (plus amount_paid on acceptance)
 * @param {object} [unit] units row: title, project, compound, area, cover_url
 * @returns {{ subject: string, html: string, text: string }}
 */
function bookingEmail(kind, booking, unit = {}) {
  const f = bookingFacts(booking || {}, unit || {});
  const confirmed = kind === 'confirmed';
  const hi = f.name ? `, ${esc(f.name)}` : '';
  const hiAr = f.name ? ` يا ${esc(f.name)}` : '';

  const heading = confirmed ? `Your stay is confirmed${hi}` : `Thank you${hi}! We have your booking request`;
  const headingAr = confirmed ? `تم تأكيد إقامتك${hiAr}` : `شكرًا${hiAr}! وصلنا طلب حجزك`;

  let lead;
  let leadAr;
  if (confirmed) {
    lead = 'We can’t wait to host you. The day before you arrive, we’ll send the location and your host’s contact.';
    leadAr = 'متحمسين لاستقبالك. قبل وصولك بيوم هنبعتلك الموقع ورقم المسؤول عن استقبالك.';
  } else if (f.isPaid) {
    lead = 'Your payment is received. Our team is preparing your stay and will confirm it shortly.';
    leadAr = 'تم استلام الدفع. فريقنا بيجهز إقامتك وهيأكدها قريبًا.';
  } else if (f.isInstapay) {
    lead = 'Your dates are held for you. Send the 50% deposit by InstaPay and our team will confirm your stay. We’ll contact you within 6 hours. Please don’t book again.';
    leadAr = 'المواعيد محجوزة لك. حوّل ٥٠٪ من المبلغ كعربون عن طريق إنستاباي وفريقنا هيأكد إقامتك. هنتواصل معاك خلال ٦ ساعات، من فضلك ما تحجزش تاني.';
  } else {
    lead = 'Our team is reviewing your request and will contact you within 6 hours to confirm it. Please don’t book again.';
    leadAr = 'فريقنا بيراجع طلبك وهيتواصل معاك خلال ٦ ساعات لتأكيده. من فضلك ما تحجزش تاني.';
  }

  const stayLine = `${f.nights} night${f.nights === 1 ? '' : 's'} · ${f.guests} guest${f.guests === 1 ? '' : 's'}`;
  const rows = [
    row('Reference', esc(f.reference), { strong: true }),
    row('Check-in', `${esc(dayText(f.checkin, 'en-GB'))}<br><span style="font-weight:400;color:${BRAND.muted};font-size:12px">from 3:00 PM</span>`),
    row('Check-out', `${esc(dayText(f.checkout, 'en-GB'))}<br><span style="font-weight:400;color:${BRAND.muted};font-size:12px">by 11:00 AM</span>`),
    row('Stay', esc(stayLine)),
    row('Payment', esc(f.method.en)),
    f.pointsDiscount > 0 ? row('Soul Points discount', `− ${esc(money(f.pointsDiscount))}`) : '',
    row('Total', esc(money(f.total)), { strong: true }),
    confirmed && f.paid != null ? row('Paid', esc(money(f.paid))) : '',
    confirmed && f.remaining ? row('Left to pay', esc(money(f.remaining)), { strong: true }) : '',
  ].join('');

  const rowsAr = [
    row('رقم الحجز', esc(f.reference), { strong: true, rtl: true }),
    row('الوصول', `${esc(dayText(f.checkin, 'ar-EG'))} · من ٣:٠٠ م`, { rtl: true }),
    row('المغادرة', `${esc(dayText(f.checkout, 'ar-EG'))} · قبل ١١:٠٠ ص`, { rtl: true }),
    row('طريقة الدفع', esc(f.method.ar), { rtl: true }),
    row('الإجمالي', esc(moneyAr(f.total)), { strong: true, rtl: true }),
    confirmed && f.remaining ? row('المتبقي', esc(moneyAr(f.remaining)), { strong: true, rtl: true }) : '',
  ].join('');

  const hero = f.photo
    ? `<tr><td style="padding:0"><img src="${esc(f.photo)}" width="600" alt="${esc(f.title)}" style="display:block;width:100%;max-width:600px;height:auto;border:0"></td></tr>`
    : '';

  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><title>Soul Hospitality</title></head>
<body style="margin:0;padding:0;background:${BRAND.page}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(confirmed ? `Confirmed: ${f.title}, ${dayText(f.checkin, 'en-GB')}` : `Request received: ${f.title}, ${dayText(f.checkin, 'en-GB')}`)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${BRAND.page}">
<tr><td align="center" style="padding:28px 12px">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:${BRAND.card};border-radius:18px;overflow:hidden;font-family:Helvetica,Arial,sans-serif;color:${BRAND.ink}">
    <tr><td align="center" style="padding:26px 24px 18px">
      <img src="${esc(site())}/soul-brand/soul-logo.png" width="56" height="56" alt="Soul Hospitality" style="display:block;border:0">
      <div style="margin-top:8px;font-size:11px;letter-spacing:0.24em;text-transform:uppercase;color:${BRAND.muted}">Soul Hospitality</div>
    </td></tr>
    ${hero}
    <tr><td style="padding:28px 32px 8px">
      ${pill(confirmed ? 'Confirmed' : f.isPaid ? 'Paid · awaiting confirmation' : 'Request received', confirmed ? 'green' : 'amber')}
      <h1 style="margin:16px 0 8px;font-family:Georgia,'Times New Roman',serif;font-size:28px;line-height:1.25;font-weight:400;color:${BRAND.ink}">${heading}</h1>
      <p style="margin:0;font-size:15px;line-height:1.6;color:${BRAND.muted}">${esc(lead)}</p>
    </td></tr>
    <tr><td style="padding:20px 32px 0">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${BRAND.soft};border-radius:14px">
        <tr><td style="padding:18px 20px 6px">
          <div style="font-family:Georgia,'Times New Roman',serif;font-size:20px;color:${BRAND.ink}">${esc(f.title)}</div>
          ${f.place ? `<div style="margin-top:2px;font-size:13px;color:${BRAND.muted}">${esc(f.place)}</div>` : ''}
        </td></tr>
        <tr><td style="padding:4px 20px 14px">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows}</table>
        </td></tr>
      </table>
    </td></tr>
    <tr><td align="center" style="padding:4px 32px 0">
      ${button(`${site()}/account`, 'View my booking')}
    </td></tr>
    <tr><td style="padding:22px 32px 4px;font-size:14px;line-height:1.6;color:${BRAND.muted}">
      Questions? Reply to this email, message us on <a href="${WHATSAPP}" style="color:${BRAND.ink};font-weight:700">WhatsApp</a> or call <a href="tel:+2${PHONE}" style="color:${BRAND.ink};font-weight:700">${PHONE}</a>.
      ${confirmed ? '' : '<br>Please have an ID or passport for every guest ready: gated compounds need them for entry permits.'}
    </td></tr>
    <tr><td style="padding:22px 32px 0"><div style="border-top:1px solid ${BRAND.line}"></div></td></tr>
    <tr><td dir="rtl" lang="ar" style="padding:20px 32px 8px;text-align:right;font-family:Tahoma,Arial,sans-serif">
      <h2 style="margin:0 0 8px;font-size:20px;font-weight:700;color:${BRAND.ink}">${headingAr}</h2>
      <p style="margin:0 0 12px;font-size:14px;line-height:1.8;color:${BRAND.muted}">${esc(leadAr)}</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" dir="rtl">${rowsAr}</table>
      <p style="margin:14px 0 0;font-size:13px;line-height:1.8;color:${BRAND.muted}">لأي استفسار رد على الإيميل ده أو كلمنا واتساب على ${PHONE}.</p>
    </td></tr>
    <tr><td align="center" style="padding:26px 24px 28px;background:${BRAND.soft};font-size:12px;line-height:1.7;color:${BRAND.muted}">
      Soul Hospitality · Holiday homes on Egypt’s coast<br>
      <a href="${esc(site())}" style="color:${BRAND.muted}">soulhospitality.co</a> · <a href="mailto:${EMAIL}" style="color:${BRAND.muted}">${EMAIL}</a> · ${PHONE}
    </td></tr>
  </table>
</td></tr>
</table>
</body></html>`;

  const text = [
    confirmed ? `Your stay is confirmed${f.name ? `, ${f.name}` : ''}.` : `Thank you${f.name ? `, ${f.name}` : ''}! We have your booking request.`,
    lead,
    '',
    `Reference: ${f.reference}`,
    `Home: ${f.title}${f.place ? ` (${f.place})` : ''}`,
    `Check-in: ${dayText(f.checkin, 'en-GB')} from 3:00 PM`,
    `Check-out: ${dayText(f.checkout, 'en-GB')} by 11:00 AM`,
    `Stay: ${stayLine}`,
    `Payment: ${f.method.en}`,
    f.pointsDiscount > 0 ? `Soul Points discount: ${money(f.pointsDiscount)}` : null,
    `Total: ${money(f.total)}`,
    confirmed && f.paid != null ? `Paid: ${money(f.paid)}` : null,
    confirmed && f.remaining ? `Left to pay: ${money(f.remaining)}` : null,
    '',
    `Your bookings: ${site()}/account`,
    `WhatsApp or call ${PHONE} · ${EMAIL}`,
    '',
    'Soul Hospitality',
  ]
    .filter((l) => l !== null)
    .join('\n');

  const subject = confirmed
    ? `Your stay is confirmed · ${f.title} · ${f.reference}`
    : `We received your booking request · ${f.title} · ${f.reference}`;

  return { subject, html, text };
}

module.exports = { bookingEmail, bookingFacts, bookingReference, esc };
