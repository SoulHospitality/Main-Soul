/**
 * Every 2 minutes: check each connected staff mailbox for new unread mail, then notify the staff member
 * (phone push + live update on any open web page). Only one server instance runs a check at a time.
 */
const cron = require('node-cron');
const { query, pool } = require('../config/db');
const { checkForNewMail, friendlyError } = require('../lib/mail/mailbox');
const { pushToStaff } = require('../lib/push');
const { emitToUsers } = require('../config/socket');

const CONCURRENCY = 5;
const LOCK_KEY = 'staff-mail-poller';
// After a failure, wait before trying that mailbox again (a wrong password must not get the account locked).
const RETRY_AFTER_ERROR = "interval '10 minutes'";
const RETRY_AFTER_AUTH_ERROR = "interval '60 minutes'";

function notification(fresh) {
  const first = fresh[0];
  const who = first.from?.name || first.from?.address || 'someone';
  if (fresh.length === 1) {
    return { title: `New email from ${who}`, body: first.subject || '(no subject)' };
  }
  return {
    title: `${fresh.length} new emails`,
    body: fresh.slice(0, 3).map((m) => `${m.from?.name || m.from?.address || ''}: ${m.subject || '(no subject)'}`).join('\n'),
  };
}

async function checkOne(account, deps) {
  try {
    const result = await deps.check(account);
    // Settings saved while we were checking reset the mailbox; don't overwrite them.
    await deps.query(
      `UPDATE staff_mail_accounts
          SET last_uid = $2, uid_validity = $3, unread_count = $4, last_checked_at = now(),
              last_error = NULL, last_error_at = NULL
        WHERE staff_id = $1 AND updated_at::text = $5`,
      [account.staff_id, result.lastUid, result.uidValidity, result.unread, account.stamp]
    );
    if (result.unread !== account.unread_count || result.fresh.length) {
      deps.emit([account.staff_id], 'mail:changed', { unread: result.unread, new: result.fresh.length });
    }
    if (result.fresh.length && account.notify) {
      deps.push([account.staff_id], {
        ...notification(result.fresh),
        data: { type: 'mail', url: '/staff/mail', uid: result.fresh[0].uid },
      });
    }
    return result.fresh.length;
  } catch (err) {
    const friendly = friendlyError(err, 'imap');
    await deps.query(
      `UPDATE staff_mail_accounts SET last_error = $2, last_error_at = now(), last_checked_at = now()
        WHERE staff_id = $1 AND updated_at::text = $3`,
      [account.staff_id, friendly.message.slice(0, 300), account.stamp]
    ).catch(() => {});
    return 0;
  }
}

/** One full pass over every mailbox that is due. Returns counts for the log. */
async function runMailCheck(deps = {}) {
  const d = { query, check: checkForNewMail, push: pushToStaff, emit: emitToUsers, ...deps };
  const { rows } = await d.query(
    `SELECT a.*, a.updated_at::text AS stamp FROM staff_mail_accounts a
       JOIN staff_users u ON u.id = a.staff_id AND u.is_active::int = 1
      WHERE a.last_error_at IS NULL
         OR a.last_error_at < now() - CASE WHEN a.last_error LIKE 'Sign-in%' THEN ${RETRY_AFTER_AUTH_ERROR} ELSE ${RETRY_AFTER_ERROR} END`
  );
  let next = 0;
  let found = 0;
  async function worker() {
    while (next < rows.length) {
      const account = rows[next++];
      const fresh = await checkOne(account, d);
      found += fresh;
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, rows.length) }, worker));
  return { checked: rows.length, new_mail: found };
}

let running = false;
async function runLocked() {
  if (running) return;
  running = true;
  const client = await pool.connect();
  try {
    const { rows } = await client.query('SELECT pg_try_advisory_lock(hashtext($1)) AS ok', [LOCK_KEY]);
    if (!rows[0]?.ok) return;
    try {
      const result = await runMailCheck();
      if (result.new_mail) console.log('[mail] check', JSON.stringify(result));
    } finally {
      await client.query('SELECT pg_advisory_unlock(hashtext($1))', [LOCK_KEY]).catch(() => {});
    }
  } catch (err) {
    if (err.code !== '42P01') console.error('[mail] check failed:', err.message);
  } finally {
    client.release();
    running = false;
  }
}

function startMailPoller() {
  cron.schedule('*/2 * * * *', () => {
    runLocked();
  });
}

module.exports = { startMailPoller, runMailCheck, notification };
