const { sendEmail } = require('./email');

const { bookingEmail, bookingReference } = require('./bookingEmailHtml');

/** The home's title, place and cover photo for the email (best effort). */
async function unitFor(booking) {
  if (!booking?.unit_id) return {};
  try {
    const { query } = require('../config/db');
    const { rows } = await query(`SELECT title, project, compound, area, cover_url FROM units WHERE id = $1`, [booking.unit_id]);
    return rows[0] || {};
  } catch {
    return {};
  }
}

async function sendBookingEmail(kind, booking) {
  const to = String(booking?.guest_email || '').trim();
  if (!to) {
    console.warn(`[email] No guest email on booking — skip ${kind} email`);
    return null;
  }
  const { subject, html, text } = bookingEmail(kind, booking, await unitFor(booking));
  return sendEmail({ to, subject, html, text });
}

/** Sent when a guest books on the website or in the app (request on hold, or card paid). */
async function sendBookingReceivedEmail(booking) {
  return sendBookingEmail('received', booking);
}

/** Sent when the team accepts the booking. Pass amount_paid so the email shows what is left to pay. */
async function sendBookingAcceptedEmail(booking) {
  return sendBookingEmail('confirmed', booking);
}

async function sendPasswordResetEmail({ email, resetUrl, fullName }) {
  const to = String(email || '').trim();
  if (!to) return null;

  const name = fullName || 'Guest';
  const subject = 'Reset your Soul Hospitality password';
  const text = [
    `Dear ${name},`,
    '',
    'We received a request to reset your Soul Hospitality account password.',
    `Open this link to choose a new password (expires in 1 hour):`,
    resetUrl,
    '',
    'If you did not request this, you can ignore this email.',
    'Soul Hospitality',
  ].join('\n');

  const html = `
    <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#283f5e">
      <h1 style="font-size:22px;margin:0 0 12px">Reset your password</h1>
      <p style="margin:0 0 16px;color:#5c6b83">Dear ${escapeHtml(name)}, we received a request to reset your account password.</p>
      <p style="margin:0 0 20px">
        <a href="${escapeHtml(resetUrl)}" style="display:inline-block;background:#283f5e;color:#fff;text-decoration:none;padding:12px 22px;border-radius:999px;font-weight:600">
          Choose a new password
        </a>
      </p>
      <p style="margin:0;color:#5c6b83;font-size:13px">This link expires in 1 hour. If you did not request a reset, ignore this email.</p>
    </div>
  `;

  return sendEmail({ to, subject, html, text });
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

module.exports = {
  bookingReference,
  sendBookingReceivedEmail,
  sendBookingAcceptedEmail,
  sendPasswordResetEmail,
};
