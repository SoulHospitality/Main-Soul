const test = require('node:test');
const assert = require('node:assert/strict');
const {
  cleanMailSettings, isPublicAddress, resolveMailHost, parseRecipients, cleanOutgoing,
} = require('./settings');
const { encryptSecret, decryptSecret, signAttachmentToken, verifyAttachmentToken } = require('./secret');
const { hasAttachments, friendlyError } = require('./mailbox');
const { runMailCheck, notification } = require('../../jobs/mailPoller');

const form = {
  email: 'Omar@Example.com', password: 'app-pass', imap_host: 'imap.example.com', imap_port: 993,
  smtp_host: 'smtp.example.com', smtp_port: '587',
};

test('settings: cleans a normal form and picks the security from the port', () => {
  const s = cleanMailSettings(form);
  assert.equal(s.email, 'omar@example.com');
  assert.equal(s.username, 'omar@example.com');
  assert.equal(s.imap_security, 'tls');
  assert.equal(s.smtp_port, 587);
  assert.equal(s.smtp_security, 'starttls');
  assert.equal(s.password, 'app-pass');
  assert.equal(s.notify, true);
});

test('settings: rejects bad ports, IP addresses, internal names and missing password', () => {
  assert.throws(() => cleanMailSettings({ ...form, imap_port: 22 }), /IMAP\) port/);
  assert.throws(() => cleanMailSettings({ ...form, smtp_port: 2525 }), /SMTP\) port/);
  assert.throws(() => cleanMailSettings({ ...form, imap_host: '127.0.0.1' }), /not an IP address/);
  assert.throws(() => cleanMailSettings({ ...form, imap_host: 'localhost' }), /not a valid name|not allowed/);
  assert.throws(() => cleanMailSettings({ ...form, smtp_host: 'db.internal' }), /not allowed/);
  assert.throws(() => cleanMailSettings({ ...form, imap_host: 'http://x.com' }), /not a valid name/);
  assert.throws(() => cleanMailSettings({ ...form, email: 'nope' }), /valid email/);
  assert.throws(() => cleanMailSettings({ ...form, password: '' }), /Password is required/);
  // An empty password keeps the saved one when updating.
  assert.equal(cleanMailSettings({ ...form, password: '' }, { staff_id: 1 }).password, null);
});

test('network guard: only public addresses', () => {
  for (const ip of ['10.1.2.3', '127.0.0.1', '169.254.169.254', '172.20.0.1', '192.168.1.1', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1']) {
    assert.equal(isPublicAddress(ip), false, ip);
  }
  for (const ip of ['142.250.27.108', '52.97.1.1', '2a00:1450:4001::6c', '::ffff:8.8.8.8']) {
    assert.equal(isPublicAddress(ip), true, ip);
  }
});

test('network guard: a name that resolves to any internal address is refused', async () => {
  const ok = await resolveMailHost('imap.example.com', async () => [{ address: '2a00:1450::1' }, { address: '93.184.216.34' }]);
  assert.equal(ok, '93.184.216.34');
  await assert.rejects(resolveMailHost('evil.example.com', async () => [{ address: '93.184.216.34' }, { address: '10.0.0.5' }]), /not allowed/);
  await assert.rejects(resolveMailHost('meta.example.com', async () => [{ address: '169.254.169.254' }]), /not allowed/);
  await assert.rejects(resolveMailHost('missing.example.com', async () => { throw new Error('ENOTFOUND'); }), /Could not find/);
});

test('recipients and compose form', () => {
  assert.deepEqual(parseRecipients('A <a@x.com>, b@y.com; a@x.com', 'To'), ['a@x.com', 'b@y.com']);
  assert.throws(() => parseRecipients('a@x.com, bad', 'To'), /not a valid email/);
  assert.throws(() => cleanOutgoing({ to: '', text: 'hi' }), /at least one recipient/);
  const out = cleanOutgoing({ to: 'a@x.com', subject: 'Hi\r\nBcc: evil@x.com', text: 'Body', in_reply_to: '<abc@x.com>', references: '<1@x> junk <2@x>' });
  assert.equal(out.subject, 'Hi Bcc: evil@x.com');
  assert.equal(out.inReplyTo, '<abc@x.com>');
  assert.deepEqual(out.references, ['<1@x>', '<2@x>']);
  assert.equal(cleanOutgoing({ to: 'a@x.com', text: 'x', in_reply_to: 'no-brackets' }).inReplyTo, null);
});

test('saved passwords are encrypted and tamper-evident', () => {
  const enc = encryptSecret('s3cret');
  assert.ok(!enc.includes('s3cret'));
  assert.notEqual(encryptSecret('s3cret'), enc);
  assert.equal(decryptSecret(enc), 's3cret');
  const parts = enc.split('.');
  parts[3] = Buffer.from('other').toString('base64');
  assert.throws(() => decryptSecret(parts.join('.')));
});

test('attachment links expire and cannot be forged', () => {
  const now = Date.now();
  const token = signAttachmentToken({ staffId: 7, uid: 42, index: 1 }, 120, now);
  assert.deepEqual(verifyAttachmentToken(token, now), { staffId: 7, uid: 42, index: 1 });
  assert.equal(verifyAttachmentToken(token, now + 121_000), null);
  const [body, mac] = token.split('.');
  const forged = Buffer.from(JSON.stringify({ s: 8, u: 42, i: 1, e: Math.floor(now / 1000) + 100 })).toString('base64url');
  assert.equal(verifyAttachmentToken(`${forged}.${mac}`, now), null);
  assert.equal(verifyAttachmentToken(`${body}.x`, now), null);
  assert.equal(verifyAttachmentToken('garbage', now), null);
});

test('attachment detection from the IMAP body structure', () => {
  assert.equal(hasAttachments({ type: 'text/plain' }), false);
  assert.equal(hasAttachments({ type: 'multipart/mixed', childNodes: [{ type: 'text/plain' }, { type: 'application/pdf', disposition: 'attachment' }] }), true);
  assert.equal(hasAttachments({ type: 'multipart/related', childNodes: [{ type: 'text/html' }, { type: 'image/png', disposition: 'inline', parameters: { name: 'logo.png' } }] }), false);
});

test('friendly errors', () => {
  assert.match(friendlyError(Object.assign(new Error('x'), { authenticationFailed: true }), 'imap').message, /Sign-in to the incoming/);
  assert.equal(friendlyError(Object.assign(new Error('x'), { code: 'EAUTH' }), 'smtp', 400).status, 400);
  assert.match(friendlyError(Object.assign(new Error('connect ETIMEDOUT'), { code: 'ETIMEDOUT' }), 'smtp').message, /Could not connect to the outgoing/);
});

test('notification text', () => {
  assert.deepEqual(notification([{ from: { name: 'Sara', address: 's@x.com' }, subject: 'Invoice' }]), { title: 'New email from Sara', body: 'Invoice' });
  assert.equal(notification([{ from: { address: 'a@x' }, subject: '' }, { from: { address: 'b@x' }, subject: 'B' }]).title, '2 new emails');
});

test('mail check: notifies on new mail, records the starting point, backs off after errors', async () => {
  const accounts = [
    { staff_id: 1, notify: true, unread_count: 0, stamp: 't1' },
    { staff_id: 2, notify: false, unread_count: 3, stamp: 't2' },
    { staff_id: 3, notify: true, unread_count: 0, stamp: 't3' },
  ];
  const updates = [];
  const pushes = [];
  const emits = [];
  const deps = {
    query: async (sql, params) => {
      if (/^\s*SELECT/.test(sql)) return { rows: accounts };
      updates.push({ sql, params });
      return { rows: [] };
    },
    check: async (acc) => {
      if (acc.staff_id === 3) throw Object.assign(new Error('bad'), { authenticationFailed: true });
      if (acc.staff_id === 1) return { lastUid: 10, uidValidity: '5', unread: 1, fresh: [{ uid: 10, from: { name: 'Sara' }, subject: 'Hi' }] };
      return { lastUid: 4, uidValidity: '5', unread: 3, fresh: [] };
    },
    push: (ids, msg) => pushes.push({ ids, msg }),
    emit: (ids, event, payload) => emits.push({ ids, event, payload }),
  };
  const result = await runMailCheck(deps);
  assert.deepEqual(result, { checked: 3, new_mail: 1 });
  assert.equal(pushes.length, 1);
  assert.deepEqual(pushes[0].ids, [1]);
  assert.equal(pushes[0].msg.title, 'New email from Sara');
  assert.equal(pushes[0].msg.data.url, '/staff/mail');
  assert.deepEqual(emits.map((e) => e.ids[0]), [1]); // staff 2: nothing changed
  const failed = updates.find((u) => u.params[0] === 3);
  assert.match(failed.params[1], /^Sign-in/);
  assert.equal(failed.params[2], 't3');
  const ok = updates.find((u) => u.params[0] === 1);
  assert.deepEqual(ok.params, [1, 10, '5', 1, 't1']);
});
