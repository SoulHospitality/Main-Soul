/**
 * One-approval rule, catch-up (requested 2026-12-14).
 *
 * Holidays, excuses and loans now need one approval, from the line manager. Requests sent before
 * that change still waited for HR (and, for loans, the Financial Manager) after the line manager
 * had approved. This job approves those on the line manager's approval, once:
 *   - it works only on the requests backed up by migration 196, re-checked under a row lock;
 *   - each request goes through the same approval effects as the review route
 *     (overlap and limit checks, leave balance, unpaid and loan deductions);
 *   - the approver recorded is the line manager who approved; HR and Finance are not stamped,
 *     their steps are switched off (needs_*_approval = false), as for new requests;
 *   - a request the effects refuse (e.g. not enough balance) stays pending, and is listed.
 * Second pass (same day, after WFH moved to one approval too): migration 198 backs up pending
 * holidays, excuses, loans and WFH that have the line manager's approval and still wait for HR
 * or Finance; the same steps approve them (WFH approval adds its half-day deduction).
 */
const { pool } = require('../config/db');

const JOB = 'one_approval_catch_up_2026_12_14';

const JOB_PENDING = 'one_approval_catch_up_pending_2026_12_14';

const KINDS = [
  { kind: 'leave', table: 'staff_leave_requests', backup: 'backup_20261214_one_approval_leave', effects: 'leaveApprovalEffects' },
  { kind: 'loan', table: 'staff_loan_requests', backup: 'backup_20261214_one_approval_loans', effects: 'loanApprovalEffects' },
];

const KINDS_PENDING = [
  { kind: 'leave', table: 'staff_leave_requests', backup: 'backup_20261214b_pending_leave', effects: 'leaveApprovalEffects' },
  { kind: 'loan', table: 'staff_loan_requests', backup: 'backup_20261214b_pending_loans', effects: 'loanApprovalEffects' },
  { kind: 'wfh', table: 'staff_wfh_requests', backup: 'backup_20261214b_pending_wfh', effects: 'wfhApprovalEffects' },
];

async function tableExists(db, name) {
  const { rows } = await db.query('SELECT to_regclass($1) AS t', [`public.${name}`]);
  return Boolean(rows[0]?.t);
}

async function approveOne(db, spec, id, effects) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `SELECT r.*, u.role, u.manager_id, u.base_salary, u.full_name,
              m.full_name AS manager_name
       FROM ${spec.table} r
       JOIN staff_users u ON u.id = r.staff_user_id
       LEFT JOIN staff_users m ON m.id = r.manager_reviewed_by
       WHERE r.id = $1
       FOR UPDATE OF r`,
      [id]
    );
    const row = rows[0];
    if (!row || row.status !== 'pending' || !row.manager_reviewed_by) {
      await client.query('ROLLBACK');
      return { id, outcome: 'skipped', reason: row ? `now ${row.status}` : 'gone' };
    }
    const staff = { id: row.staff_user_id, role: row.role, manager_id: row.manager_id, base_salary: row.base_salary, full_name: row.full_name };
    const managerId = row.manager_reviewed_by;
    const extra = (await effects(client, row, staff, managerId)) || {};
    const extraCols = Object.keys(extra);
    const loanCols = spec.kind === 'loan' ? ', needs_finance_approval = false' : '';
    const { rows: updated } = await client.query(
      `UPDATE ${spec.table} SET
         status = 'approved',
         needs_hr_approval = false${loanCols},
         reviewed_by = $2,
         reviewed_at = now()
         ${extraCols.map((col, i) => `, ${col} = $${3 + i}`).join('')}
       WHERE id = $1
       RETURNING *`,
      [id, managerId, ...extraCols.map((col) => extra[col])]
    );
    await client.query('COMMIT');
    return { id, outcome: 'approved', before: row, after: updated[0], actor: { id: managerId, full_name: row.manager_name } };
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* ignore */ }
    return { id, outcome: 'left_pending', reason: err.message };
  } finally {
    client.release();
  }
}

/**
 * Runs the catch-up once. `helpers` holds the approval effects from routes/pms/hr.js;
 * `notify` (optional) tells each staff member their request was approved.
 */
async function runOneApprovalCatchUp({ db = pool, helpers, notify = null, log = console, job = JOB, kinds = KINDS } = {}) {
  if (!(await tableExists(db, 'one_time_jobs'))) return { ran: false, reason: 'migration 196 not applied' };
  if (!(await tableExists(db, kinds[0].backup))) return { ran: false, reason: 'backups not taken yet' };
  const claim = await db.query(
    'INSERT INTO one_time_jobs (name) VALUES ($1) ON CONFLICT (name) DO NOTHING RETURNING name',
    [job]
  );
  if (!claim.rows.length) return { ran: false, reason: 'already ran' };

  const result = { approved: [], left_pending: [], skipped: [] };
  for (const spec of kinds) {
    if (!(await tableExists(db, spec.backup))) continue;
    const { rows } = await db.query(`SELECT id FROM ${spec.backup} ORDER BY id`);
    for (const { id } of rows) {
      const r = await approveOne(db, spec, id, helpers[spec.effects]);
      const entry = { kind: spec.kind, id, ...(r.reason ? { reason: r.reason } : {}) };
      result[r.outcome].push(entry);
      if (r.outcome === 'approved' && notify) {
        try { await notify(spec.kind, r.before, r.after, r.actor); } catch (err) { log.error(`[one-approval] notify ${spec.kind} ${id}:`, err.message); }
      }
    }
  }
  await db.query('UPDATE one_time_jobs SET finished_at = now(), result = $2 WHERE name = $1', [job, JSON.stringify(result)]);
  log.log(
    `[one-approval] ${job}: approved ${result.approved.length}, left pending ${result.left_pending.length}, skipped ${result.skipped.length}`
  );
  for (const p of result.left_pending) log.log(`[one-approval] left pending ${p.kind} #${p.id}: ${p.reason}`);
  return { ran: true, ...result };
}

/** The second pass: pending requests (any kind) with the line manager's approval, from migration 198. */
function runPendingCatchUp(opts = {}) {
  return runOneApprovalCatchUp({ ...opts, job: JOB_PENDING, kinds: KINDS_PENDING });
}

module.exports = { runOneApprovalCatchUp, runPendingCatchUp, JOB, JOB_PENDING };
