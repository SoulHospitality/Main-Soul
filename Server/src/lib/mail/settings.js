/**
 * Staff mail settings: validation of what a staff member types in, and the network guard that stops
 * the server being pointed at internal addresses (SSRF). Pure apart from the DNS lookup, which is injectable.
 */
const net = require('net');
const dns = require('dns').promises;

// Only real mail ports. Implicit TLS on 993/465; STARTTLS (required, never plain) on 143/587/25.
const IMAP_PORTS = { 993: 'tls', 143: 'starttls' };
const SMTP_PORTS = { 465: 'tls', 587: 'starttls', 25: 'starttls' };

const EMAIL_RE = /^[^\s@<>()",;:\\]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
const HOST_RE = /^(?=.{1,253}$)[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

function bad(message) {
  return Object.assign(new Error(message), { status: 400 });
}

function text(value, max) {
  return String(value ?? '').trim().slice(0, max);
}

function isEmail(value) {
  return typeof value === 'string' && value.length <= 254 && EMAIL_RE.test(value);
}

function cleanHost(value, label) {
  const host = text(value, 253).toLowerCase().replace(/\.$/, '');
  if (!host) throw bad(`${label} server is required.`);
  if (net.isIP(host)) throw bad(`${label} server must be a name like mail.example.com, not an IP address.`);
  if (!HOST_RE.test(host)) throw bad(`${label} server is not a valid name.`);
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw bad(`${label} server is not allowed.`);
  }
  return host;
}

function cleanPort(value, allowed, label) {
  const port = Number(value);
  if (!Number.isInteger(port) || !allowed[port]) {
    throw bad(`${label} port must be one of ${Object.keys(allowed).join(', ')}.`);
  }
  return port;
}

/**
 * Validates the settings form. `existing` is the saved account (if any): an empty password keeps the saved one.
 * Returns the clean settings plus `password` (plain, only when a new one was typed).
 */
function cleanMailSettings(body = {}, existing = null) {
  const email = text(body.email, 254).toLowerCase();
  if (!isEmail(email)) throw bad('Enter a valid email address.');
  const username = text(body.username, 254) || email;
  const password = typeof body.password === 'string' ? body.password : '';
  if (password.length > 512) throw bad('Password is too long.');
  if (!password && !existing) throw bad('Password is required.');
  const imapPort = cleanPort(body.imap_port, IMAP_PORTS, 'Incoming (IMAP)');
  const smtpPort = cleanPort(body.smtp_port, SMTP_PORTS, 'Outgoing (SMTP)');
  return {
    email,
    display_name: text(body.display_name, 120) || null,
    username,
    password: password || null,
    imap_host: cleanHost(body.imap_host, 'Incoming (IMAP)'),
    imap_port: imapPort,
    imap_security: IMAP_PORTS[imapPort],
    smtp_host: cleanHost(body.smtp_host, 'Outgoing (SMTP)'),
    smtp_port: smtpPort,
    smtp_security: SMTP_PORTS[smtpPort],
    notify: body.notify === undefined ? true : body.notify === true || body.notify === 'true',
  };
}

// Addresses the server must never connect to on a staff member's behalf.
const blocked = new net.BlockList();
for (const [addr, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
]) blocked.addSubnet(addr, bits, 'ipv4');
for (const [addr, bits] of [
  ['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['64:ff9b::', 96], ['2001:db8::', 32],
]) blocked.addSubnet(addr, bits, 'ipv6');

function isPublicAddress(address) {
  const family = net.isIP(address);
  if (!family) return false;
  if (family === 6) {
    const mapped = address.toLowerCase().match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPublicAddress(mapped[1]);
    if (/^::ffff:/i.test(address)) return false;
    return !blocked.check(address, 'ipv6');
  }
  return !blocked.check(address, 'ipv4');
}

/**
 * Resolves a mail host and returns one address to connect to. Every address the name resolves to must be
 * public; the caller connects to the returned IP (with the host name for TLS), so DNS can't be swapped after.
 */
async function resolveMailHost(host, lookup = (h) => dns.lookup(h, { all: true, verbatim: true })) {
  let addresses;
  try {
    addresses = await lookup(host);
  } catch {
    throw bad(`Could not find the server ${host}. Check the spelling.`);
  }
  const list = (addresses || []).map((a) => (typeof a === 'string' ? a : a.address)).filter(Boolean);
  if (!list.length) throw bad(`Could not find the server ${host}.`);
  if (!list.every(isPublicAddress)) throw bad(`The server ${host} is not allowed.`);
  return list.find((a) => net.isIP(a) === 4) || list[0];
}

/** Splits "a@x.com, B <b@y.com>" into clean addresses. Throws on any invalid one. */
function parseRecipients(value, label, max = 20) {
  const raw = Array.isArray(value) ? value.join(',') : String(value || '');
  const out = [];
  for (const part of raw.split(/[,;\n]/)) {
    const piece = part.trim();
    if (!piece) continue;
    const angle = piece.match(/<([^<>]+)>\s*$/);
    const address = (angle ? angle[1] : piece).trim().toLowerCase();
    if (!isEmail(address)) throw bad(`${label}: "${piece.slice(0, 80)}" is not a valid email address.`);
    if (!out.includes(address)) out.push(address);
  }
  if (out.length > max) throw bad(`${label}: at most ${max} addresses.`);
  return out;
}

const MESSAGE_ID_RE = /^<[^<>\s]{1,250}>$/;

/** Validates a compose form. Attachments are checked separately (multer limits). */
function cleanOutgoing(body = {}) {
  const to = parseRecipients(body.to, 'To');
  const cc = parseRecipients(body.cc, 'Cc');
  const bcc = parseRecipients(body.bcc, 'Bcc');
  if (!to.length) throw bad('Add at least one recipient.');
  if (to.length + cc.length + bcc.length > 30) throw bad('Too many recipients (30 at most).');
  const subject = text(body.subject, 300).replace(/[\r\n]+/g, ' ');
  const message = String(body.text ?? '').slice(0, 100_000);
  if (!subject && !message.trim()) throw bad('Write a subject or a message.');
  const inReplyTo = text(body.in_reply_to, 260);
  const references = text(body.references, 4000).split(/\s+/).filter((r) => MESSAGE_ID_RE.test(r)).slice(-30);
  return {
    to,
    cc,
    bcc,
    subject,
    text: message,
    inReplyTo: MESSAGE_ID_RE.test(inReplyTo) ? inReplyTo : null,
    references,
  };
}

module.exports = {
  IMAP_PORTS,
  SMTP_PORTS,
  isEmail,
  cleanMailSettings,
  isPublicAddress,
  resolveMailHost,
  parseRecipients,
  cleanOutgoing,
};
