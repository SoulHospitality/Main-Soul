const { Resend } = require('resend');
const nodemailer = require('nodemailer');

function getResendClient() {
  const apiKey = String(process.env.RESEND_API_KEY || '').trim();
  if (!apiKey || apiKey.includes('xxxxxxxxx')) return null;
  return new Resend(apiKey);
}

function defaultFrom() {
  return (
    process.env.MAIL_FROM ||
    process.env.INQUIRY_FROM_EMAIL ||
    'Soul Hospitality <onboarding@resend.dev>'
  );
}


/** The company mailbox (e.g. info@soulhospitality.co on mail.soulhospitality.co), when it is configured. */
function smtpConfigured() {
  return !!(String(process.env.SMTP_HOST || '').trim() && String(process.env.SMTP_USER || '').trim() && process.env.SMTP_PASS);
}

let smtpTransport = null;
function smtp() {
  if (!smtpTransport) {
    const port = Number(process.env.SMTP_PORT || 587);
    smtpTransport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      // Port 465 is SSL/TLS from the start; other ports upgrade with STARTTLS.
      secure: process.env.SMTP_SECURE != null && process.env.SMTP_SECURE !== '' ? String(process.env.SMTP_SECURE) === 'true' : port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      connectionTimeout: 20_000,
      greetingTimeout: 20_000,
      socketTimeout: 30_000,
    });
  }
  return smtpTransport;
}

async function sendEmail({ to, subject, html, text, attachments }) {
  // The company mailbox wins when it is set up, so guests get mail from info@soulhospitality.co
  // (and it lands in the mailbox's Sent folder on the mail server's side). Resend stays as the fallback.
  if (smtpConfigured()) {
    return smtp().sendMail({
      // The mail server only sends as its own mailbox.
      from: process.env.SMTP_FROM || `Soul Hospitality <${String(process.env.SMTP_USER).trim()}>`,
      to,
      subject,
      html,
      text,
      attachments: (attachments || []).map((file) => ({ filename: file.filename, content: file.content })),
    });
  }

  const resend = getResendClient();
  const files = (attachments || []).map((file) => ({
    filename: file.filename,
    content: Buffer.isBuffer(file.content) ? file.content.toString('base64') : file.content,
  }));

  if (resend) {
    const { data, error } = await resend.emails.send({
      from: defaultFrom(),
      to: Array.isArray(to) ? to : [to],
      subject,
      html,
      text,
      attachments: files.length ? files : undefined,
    });
    if (error) {
      throw new Error(`Resend failed: ${error.message || JSON.stringify(error)}`);
    }
    return data;
  }

  console.log('[email:dev]', { to, subject });
  return { id: 'dev-log' };
}

module.exports = { sendEmail, getResendClient, defaultFrom, smtpConfigured };
