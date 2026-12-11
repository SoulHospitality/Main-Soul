/** Mail helpers shared by the website Mail page and the mobile app (@pms/mail). Pure functions only. */

/** Common providers: picked from the email address to fill the server fields. */
export const PROVIDERS = [
  { id: 'gmail', label: 'Gmail', match: /@(gmail|googlemail)\.com$/i, imap_host: 'imap.gmail.com', imap_port: 993, smtp_host: 'smtp.gmail.com', smtp_port: 465, help: 'Gmail needs an app password: Google Account → Security → 2-Step Verification → App passwords.' },
  { id: 'outlook', label: 'Outlook / Hotmail', match: /@(outlook|hotmail|live|msn)\.[a-z.]+$/i, imap_host: 'outlook.office365.com', imap_port: 993, smtp_host: 'smtp.office365.com', smtp_port: 587, help: 'Outlook may need an app password if two-step sign-in is on.' },
  { id: 'yahoo', label: 'Yahoo', match: /@(yahoo|ymail)\.[a-z.]+$/i, imap_host: 'imap.mail.yahoo.com', imap_port: 993, smtp_host: 'smtp.mail.yahoo.com', smtp_port: 465, help: 'Yahoo needs an app password: Account security → Generate app password.' },
  { id: 'icloud', label: 'iCloud', match: /@(icloud|me|mac)\.com$/i, imap_host: 'imap.mail.me.com', imap_port: 993, smtp_host: 'smtp.mail.me.com', smtp_port: 587, help: 'iCloud needs an app-specific password from appleid.apple.com.' },
];

export function providerFor(email) {
  return PROVIDERS.find((p) => p.match.test(String(email || '').trim())) || null;
}

/** For a company domain the usual guess is mail.<domain> (cPanel and most hosts). */
export function guessServers(email) {
  const known = providerFor(email);
  if (known) return { imap_host: known.imap_host, imap_port: known.imap_port, smtp_host: known.smtp_host, smtp_port: known.smtp_port };
  const domain = String(email || '').split('@')[1];
  if (!domain || !domain.includes('.')) return null;
  return { imap_host: `mail.${domain}`, imap_port: 993, smtp_host: `mail.${domain}`, smtp_port: 465 };
}

export function personLabel(p) {
  if (!p) return '';
  return p.name || p.address || '';
}

export function listDate(value, now = new Date()) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const sameYear = d.getFullYear() === now.getFullYear();
  return d.toLocaleDateString([], sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
}

export function fullDate(value) {
  if (!value) return '';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function fileSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * The email's HTML for a sandboxed iframe (no scripts, no forms, no same-origin access).
 * Remote images stay blocked until the reader allows them, so senders can't track when mail is opened.
 */
export function emailDocument(html, { allowImages = false } = {}) {
  const img = allowImages ? 'img-src https: http: data: cid:;' : 'img-src data: cid:;';
  const csp = `default-src 'none'; style-src 'unsafe-inline'; font-src data:; ${img} script-src 'none'; object-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'`;
  const hideBlocked = allowImages ? '' : 'img[src^="http"],img[src^="//"]{display:none!important}';
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><base target="_blank"><style>${hideBlocked}body{margin:0;padding:16px;font:14px/1.5 -apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#1f2937;word-wrap:break-word}img{max-width:100%;height:auto}table{max-width:100%}pre{white-space:pre-wrap}</style></head><body>${html || ''}</body></html>`;
}

export function hasRemoteImages(html) {
  return /<img[^>]+src\s*=\s*["']?\s*https?:/i.test(String(html || '')) || /url\(\s*["']?https?:/i.test(String(html || ''));
}

/** Prefills a reply: To = Reply-To or sender, "Re:" subject, quoted text, threading headers. */
export function replyDraft(message, { all = false, ownEmail = '' } = {}) {
  const own = String(ownEmail).toLowerCase();
  const to = (message.reply_to?.length ? message.reply_to : [message.from]).filter(Boolean).map((p) => p.address);
  const cc = all
    ? [...(message.to || []), ...(message.cc || [])].map((p) => p.address).filter((a) => a && a !== own && !to.includes(a))
    : [];
  const subject = /^re:/i.test(message.subject || '') ? message.subject : `Re: ${message.subject || ''}`.trim();
  const quoted = String(message.text || '').split('\n').map((l) => `> ${l}`).join('\n');
  const intro = `On ${fullDate(message.date)}, ${personLabel(message.from)} wrote:`;
  return {
    to: to.join(', '),
    cc: cc.join(', '),
    bcc: '',
    subject,
    text: `\n\n${intro}\n${quoted}`,
    in_reply_to: message.message_id || '',
    references: message.references || '',
  };
}

export function forwardDraft(message) {
  const head = [
    '---------- Forwarded message ----------',
    `From: ${personLabel(message.from)} <${message.from?.address || ''}>`,
    `Date: ${fullDate(message.date)}`,
    `Subject: ${message.subject || ''}`,
    `To: ${(message.to || []).map((p) => p.address).join(', ')}`,
  ].join('\n');
  return { to: '', cc: '', bcc: '', subject: /^fwd?:/i.test(message.subject || '') ? message.subject : `Fwd: ${message.subject || ''}`, text: `\n\n${head}\n\n${message.text || ''}`, in_reply_to: '', references: '' };
}
