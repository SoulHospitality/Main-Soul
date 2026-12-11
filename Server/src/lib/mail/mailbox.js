/**
 * Talking to a staff member's own mail server: IMAP to read, SMTP to send.
 * Every connection goes to an address checked by resolveMailHost (public IPs only), with TLS required
 * and the certificate checked against the host name the staff member typed.
 */
const { ImapFlow } = require('imapflow');
const nodemailer = require('nodemailer');
const MailComposer = require('nodemailer/lib/mail-composer');
const { simpleParser } = require('mailparser');
const { convert: htmlToText } = require('html-to-text');
const { resolveMailHost } = require('./settings');
const { decryptSecret } = require('./secret');

const PAGE_SIZE = 25;
const MAX_MESSAGE_BYTES = 30 * 1024 * 1024;
const MAX_HTML_CHARS = 3_000_000;
const MAX_TEXT_CHARS = 500_000;
const IDLE_CLOSE_MS = 90_000;
const TIMEOUTS = { connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 60_000 };
// These providers file sent mail themselves; appending would make a duplicate.
const AUTO_SAVES_SENT = /(^|\.)(gmail\.com|googlemail\.com|outlook\.com|office365\.com|hotmail\.com|live\.com)$/;

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

/** Turns library and network errors into a message a staff member can act on. */
function friendlyError(err, side, status = 502) {
  if (err && err.status && err.status < 500) return err;
  const label = side === 'smtp' ? 'outgoing (SMTP)' : 'incoming (IMAP)';
  const msg = String(err?.message || '');
  if (err?.authenticationFailed || err?.code === 'EAUTH' || /authenticat|invalid credentials|login failed/i.test(msg)) {
    return httpError(status === 502 ? 401 : status, `Sign-in to the ${label} server failed. Check the username and password. Gmail and Outlook need an app password.`);
  }
  if (/certificate|self[- ]signed|altnames|CERT_/i.test(msg) || /CERT/.test(err?.code || '')) {
    return httpError(status, `The ${label} server's security certificate does not match its name.`);
  }
  if (/STARTTLS|upgrade connection|requireTLS/i.test(msg) || err?.code === 'ETLS') {
    return httpError(status, `The ${label} server does not offer an encrypted connection on this port.`);
  }
  if (['ETIMEDOUT', 'ETIMEOUT', 'ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH', 'ENETUNREACH', 'ESOCKET', 'ECONNECTION', 'NoConnection'].includes(err?.code) || /timeout|timed out|connect/i.test(msg)) {
    return httpError(status, `Could not connect to the ${label} server. Check the server name and port.`);
  }
  return httpError(status, `The ${label} server returned an error: ${msg.slice(0, 160) || 'unknown error'}`);
}

async function openImap(account, password) {
  const ip = await resolveMailHost(account.imap_host);
  const client = new ImapFlow({
    host: ip,
    servername: account.imap_host,
    port: account.imap_port,
    secure: account.imap_security === 'tls',
    ...(account.imap_security === 'starttls' ? { doSTARTTLS: true } : {}),
    auth: { user: account.username, pass: password },
    tls: { servername: account.imap_host, minVersion: 'TLSv1.2' },
    logger: false,
    disableAutoIdle: true,
    ...TIMEOUTS,
  });
  client.on('error', () => {}); // surfaced through the awaited calls instead
  try {
    await client.connect();
  } catch (err) {
    client.close();
    throw err;
  }
  return client;
}

function smtpTransport(account, password, ip) {
  return nodemailer.createTransport({
    host: ip,
    port: account.smtp_port,
    secure: account.smtp_security === 'tls',
    requireTLS: account.smtp_security === 'starttls',
    auth: { user: account.username, pass: password },
    tls: { servername: account.smtp_host, minVersion: 'TLSv1.2' },
    ...TIMEOUTS,
  });
}

/** Signs in to both servers with these settings. Throws a friendly 400 error when either fails. */
async function testAccount(account, password) {
  let client;
  try {
    client = await openImap(account, password);
  } catch (err) {
    throw friendlyError(err, 'imap', 400);
  } finally {
    if (client) await client.logout().catch(() => client.close());
  }
  let transport;
  try {
    const ip = await resolveMailHost(account.smtp_host);
    transport = smtpTransport(account, password, ip);
    await transport.verify();
  } catch (err) {
    throw friendlyError(err, 'smtp', 400);
  } finally {
    if (transport) transport.close();
  }
}

// One open IMAP connection per staff member, closed after a short idle time.
const live = new Map();

function dropConnection(staffId) {
  const entry = live.get(staffId);
  if (!entry) return;
  live.delete(staffId);
  clearTimeout(entry.timer);
  entry.ready.then((c) => c.logout().catch(() => c.close())).catch(() => {});
}

async function connectionFor(account) {
  const stamp = new Date(account.updated_at).toISOString();
  let entry = live.get(account.staff_id);
  if (entry && entry.stamp !== stamp) {
    dropConnection(account.staff_id);
    entry = null;
  }
  if (entry) {
    const client = await entry.ready.catch(() => null);
    if (client && client.usable) return { entry, client };
    if (live.get(account.staff_id) === entry) dropConnection(account.staff_id);
  }
  entry = { stamp, timer: null, ready: openImap(account, decryptSecret(account.password_enc)) };
  live.set(account.staff_id, entry);
  try {
    return { entry, client: await entry.ready };
  } catch (err) {
    if (live.get(account.staff_id) === entry) live.delete(account.staff_id);
    throw err;
  }
}

/** Runs `fn(client)` on this staff member's mailbox connection. */
async function withMailbox(account, fn) {
  let conn;
  try {
    conn = await connectionFor(account);
  } catch (err) {
    throw friendlyError(err, 'imap');
  }
  clearTimeout(conn.entry.timer);
  try {
    return await fn(conn.client);
  } catch (err) {
    if (!conn.client.usable) dropConnection(account.staff_id);
    throw err.status ? err : friendlyError(err, 'imap');
  } finally {
    if (live.get(account.staff_id) === conn.entry) {
      conn.entry.timer = setTimeout(() => dropConnection(account.staff_id), IDLE_CLOSE_MS);
      conn.entry.timer.unref?.();
    }
  }
}

function address(a) {
  if (!a) return null;
  return { name: a.name || '', address: (a.address || '').toLowerCase() };
}

function hasAttachments(node) {
  if (!node) return false;
  if (Array.isArray(node.childNodes) && node.childNodes.some(hasAttachments)) return true;
  if (node.disposition === 'attachment') return true;
  const named = node.dispositionParameters?.filename || node.parameters?.name;
  return Boolean(named && node.disposition !== 'inline' && !/^(text|multipart)\//.test(node.type || ''));
}

function summary(msg) {
  const env = msg.envelope || {};
  return {
    uid: msg.uid,
    from: address(env.from?.[0]),
    to: (env.to || []).map(address),
    subject: env.subject || '',
    date: (env.date || msg.internalDate || null),
    seen: Boolean(msg.flags?.has('\\Seen')),
    flagged: Boolean(msg.flags?.has('\\Flagged')),
    has_attachments: hasAttachments(msg.bodyStructure),
    size: msg.size || 0,
  };
}

/** One page of the inbox, newest first. */
async function listInbox(account, page = 0) {
  return withMailbox(account, async (client) => {
    const lock = await client.getMailboxLock('INBOX');
    try {
      await client.noop(); // picks up mail that arrived since the folder was opened
      const total = client.mailbox.exists || 0;
      const end = total - page * PAGE_SIZE;
      if (end < 1) return { items: [], total, page, has_more: false };
      const start = Math.max(1, end - PAGE_SIZE + 1);
      const items = [];
      for await (const msg of client.fetch(`${start}:${end}`, { uid: true, envelope: true, flags: true, bodyStructure: true, size: true, internalDate: true })) {
        items.push(summary(msg));
      }
      items.sort((a, b) => b.uid - a.uid);
      return { items, total, page, has_more: start > 1 };
    } finally {
      lock.release();
    }
  });
}

async function parseMessage(client, uid) {
  const meta = await client.fetchOne(String(uid), { uid: true, size: true }, { uid: true });
  if (!meta) throw httpError(404, 'This email no longer exists. It may have been moved or deleted.');
  if (meta.size > MAX_MESSAGE_BYTES) throw httpError(413, 'This email is too large to open here.');
  const { content } = await client.download(String(uid), undefined, { uid: true });
  return simpleParser(content);
}

function attachmentList(parsed) {
  return (parsed.attachments || [])
    .map((a, index) => ({ index, filename: a.filename || `attachment-${index + 1}`, content_type: a.contentType || 'application/octet-stream', size: a.size || a.content?.length || 0, related: Boolean(a.related) }))
    .filter((a) => !a.related)
    .map(({ related, ...a }) => a);
}

/** Plain text of an email; HTML-only emails are converted (the phone app shows text only). */
function bodyText(parsed) {
  if (parsed.text && parsed.text.trim()) return String(parsed.text);
  if (typeof parsed.html !== 'string') return '';
  return htmlToText(parsed.html.slice(0, MAX_HTML_CHARS), { wordwrap: false, selectors: [{ selector: 'img', format: 'skip' }] });
}

function addressList(field) {
  if (!field) return [];
  const groups = Array.isArray(field) ? field : [field];
  return groups.flatMap((g) => g.value || []).map(address).filter((a) => a && a.address);
}

/** Opens one email (and marks it read). HTML is returned as-is: clients must show it sandboxed. */
async function readMessage(account, uid) {
  return withMailbox(account, async (client) => {
    const lock = await client.getMailboxLock('INBOX');
    try {
      const parsed = await parseMessage(client, uid);
      await client.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true }).catch(() => {});
      const html = typeof parsed.html === 'string' && parsed.html.length <= MAX_HTML_CHARS ? parsed.html : null;
      const refs = Array.isArray(parsed.references) ? parsed.references : parsed.references ? [parsed.references] : [];
      return {
        uid,
        subject: parsed.subject || '',
        from: addressList(parsed.from)[0] || null,
        to: addressList(parsed.to),
        cc: addressList(parsed.cc),
        reply_to: addressList(parsed.replyTo),
        date: parsed.date || null,
        message_id: parsed.messageId || null,
        references: [...refs, parsed.messageId].filter(Boolean).join(' '),
        html,
        text: bodyText(parsed).slice(0, MAX_TEXT_CHARS),
        attachments: attachmentList(parsed),
      };
    } finally {
      lock.release();
    }
  });
}

async function readAttachment(account, uid, index) {
  return withMailbox(account, async (client) => {
    const lock = await client.getMailboxLock('INBOX');
    try {
      const parsed = await parseMessage(client, uid);
      const att = (parsed.attachments || [])[index];
      if (!att || att.related) throw httpError(404, 'Attachment not found.');
      return { filename: att.filename || `attachment-${index + 1}`, content: att.content };
    } finally {
      lock.release();
    }
  });
}

async function unreadCount(account) {
  return withMailbox(account, async (client) => {
    const st = await client.status('INBOX', { unseen: true });
    return st.unseen || 0;
  });
}

/** Sends an email through the staff member's SMTP server, then files a copy in their Sent folder. */
async function sendMessage(account, out, files = []) {
  const password = decryptSecret(account.password_enc);
  const mail = {
    from: { name: account.display_name || '', address: account.email },
    to: out.to,
    cc: out.cc,
    bcc: out.bcc,
    subject: out.subject,
    text: out.text,
    ...(out.inReplyTo ? { inReplyTo: out.inReplyTo } : {}),
    ...(out.references.length ? { references: out.references } : {}),
    attachments: files.map((f) => ({ filename: f.originalname || 'attachment', content: f.buffer, contentType: f.mimetype || 'application/octet-stream' })),
  };
  const raw = await new MailComposer(mail).compile().build(); // Bcc header is left out of the message
  let transport;
  try {
    const ip = await resolveMailHost(account.smtp_host);
    transport = smtpTransport(account, password, ip);
    await transport.sendMail({ envelope: { from: account.email, to: [...out.to, ...out.cc, ...out.bcc] }, raw });
  } catch (err) {
    throw friendlyError(err, 'smtp');
  } finally {
    if (transport) transport.close();
  }
  let saved = false;
  if (!AUTO_SAVES_SENT.test(account.imap_host)) {
    saved = await withMailbox(account, async (client) => {
      const boxes = await client.list();
      const sent = boxes.find((b) => b.specialUse === '\\Sent') || boxes.find((b) => /^(inbox\.)?sent( items| messages)?$/i.test(b.path));
      if (!sent) return false;
      await client.append(sent.path, raw, ['\\Seen']);
      return true;
    }).catch(() => false);
  }
  return { sent: true, saved_to_sent: saved || AUTO_SAVES_SENT.test(account.imap_host) };
}

/**
 * For the background check: new unread mail since `lastUid`. Opens its own short connection.
 * Returns { uidValidity, lastUid, unread, fresh: [summary] }. The first check only records a starting point.
 */
async function checkForNewMail(account) {
  const client = await openImap(account, decryptSecret(account.password_enc));
  try {
    const st = await client.status('INBOX', { uidNext: true, uidValidity: true, unseen: true });
    const top = Math.max(0, Number(st.uidNext || 1) - 1);
    const validity = String(st.uidValidity ?? '');
    const prev = account.last_uid == null ? null : Number(account.last_uid);
    const fresh = [];
    if (prev != null && account.uid_validity === validity && top > prev) {
      const lock = await client.getMailboxLock('INBOX', { readOnly: true });
      try {
        for await (const msg of client.fetch(`${prev + 1}:*`, { uid: true, envelope: true, flags: true }, { uid: true })) {
          if (msg.uid > prev && !msg.flags?.has('\\Seen')) fresh.push(summary(msg));
        }
      } finally {
        lock.release();
      }
    }
    return { uidValidity: validity, lastUid: top, unread: st.unseen || 0, fresh: fresh.sort((a, b) => b.uid - a.uid).slice(0, 20) };
  } finally {
    await client.logout().catch(() => client.close());
  }
}

module.exports = {
  PAGE_SIZE,
  friendlyError,
  testAccount,
  listInbox,
  readMessage,
  readAttachment,
  unreadCount,
  sendMessage,
  checkForNewMail,
  dropConnection,
  hasAttachments,
};
