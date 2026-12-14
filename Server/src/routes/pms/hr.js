const express = require('express');
const { readFirstSheetRows } = require('../../lib/attendanceWorkbook');
const { query, pool } = require('../../config/db');
const { applyPayrollRules } = require('../../lib/hrPayrollRules');
const { cleanEmergencyHoliday, coversStaff, holidayFor, listEmergencyHolidays } = require('../../lib/emergencyHolidays');
const { workedMinutesByDay, settleWeeklyHours, hoursMetDaysOffInRange } = require('../../lib/weeklyHours');
const { requireRoles } = require('../../middleware/auth');
const { excelUpload } = require('../../config/cloudinary');
const {
  dailyRate,
  computeLatenessDeduction,
  computeAbsenceDeduction,
  computeHalfDayDeduction,
  cairoParts,
  PAID_EXCUSE_MAX_PER_MONTH,
  PAID_EXCUSE_MAX_HOURS,
  canRequestHolidays,
  leaveTypeRequiresHolidayAccess,
  leaveTypeRequiresApproval,
  leaveApprovalPolicy,
  leaveTypeApprovalMode,
  leaveDayDeductionAmount,
  enumerateDateRange,
  computeUnpaidLeaveDeduction,
  computeUnpaidExcuseDeduction,
  isExcuseLeaveType,
  leaveDoesNotAffectAttendance,
  normalizeExcuseLeaveType,
  assertExcuseWindow,
  assertMissionWindow,
  hourlyRate,
  monthsBetween,
  HR_TEAM_ROLES,
  assertCanEditStaffCompensation,
  canEditStaffCompensation,
  nextPayrollPeriod,
  payrollCycleBounds,
  payrollCycleForDate,
  payrollCycleKey,
  PAYSLIP_PENDING_MESSAGE,
  staffPayslipWithheld,
  dateCoveredByRanges,
  parseAttendanceRows,
  parseHtmlExcelTables,
  collapsePunchAttendance,
  fillMissingOfficeAbsences,
  isDoorPunchLog,
  normalizePersonId,
  matchAttendanceStaff,
  assertOriginalRecordsAttendanceTemplate,
  roundMoney,
  splitSalaryAdjustments,
  hasOfficeAttendance,
  isScheduledDayOff,
  workingDatesInRange,
  isFieldOperationsRole,
  canRequestWfh,
  canRequestStaffBenefits,
  canRequestLoan,
  staffRequestPolicy,
  wfhRequestPolicy,
  loanRequestPolicy,
  canViewAllStaffRequests,
  canSeeRequestHistory,
  eligibleReviewSlots,
  applyRequestReview,
  describeRequestApproval,
  isUnpaidLeaveUnlimited,
  refreshDeductionRules,
  DEFAULT_ATTENDANCE_CHECKOUT,
  shiftOf,
  minutesToHhMm,
  isWeeklyHoursStaff,
} = require('../../lib/hrRules');
const { weekSummary } = require('../../lib/weeklyHours');
const { loadManagerIds, sqlStaffManagedBy } = require('../../lib/staffManagers');
const { logAudit } = require('../../lib/audit');
const { notifyRequestSubmitted, notifyRequestReviewed, requestCategory } = require('../../lib/requestNotifications');

const router = express.Router();

router.use(async (_req, _res, next) => {
  try {
    await refreshDeductionRules();
  } catch (err) {
    console.error('[hr-rules]', err.message);
  }
  next();
});

const HR_ROLES = ['admin', ...HR_TEAM_ROLES];

function isHrActor(user) {
  return user && (user.role === 'admin' || HR_TEAM_ROLES.includes(user.role));
}

function assertCanTargetBenefits(staff) {
  if (!canRequestStaffBenefits(staff?.role)) {
    const err = new Error('Admins do not request holidays or work-from-home days');
    err.status = 403;
    throw err;
  }
}

function assertCanTargetLoan(staff) {
  if (!canRequestLoan(staff?.role)) {
    const err = new Error('This account cannot request loans');
    err.status = 403;
    throw err;
  }
}

function requestListScope(actor, { mine, alias = 'r', staffAlias = 'u', kind, history = false } = {}) {
  const params = [];
  const where = [];
  const wantMine = mine === '1' || mine === 1 || mine === true;
  const wantHistory = history === true || history === '1' || history === 1;
  // CEO (and HR/HR Manager in history mode) list every request. Managers see self + direct reports.
  if (wantMine || !canViewAllStaffRequests(actor, { history: wantHistory })) {
    params.push(actor.id);
    const me = `$${params.length}`;
    if (wantMine) {
      where.push(`${alias}.staff_user_id = ${me}`);
    } else {
      const parts = [`${alias}.staff_user_id = ${me}`, sqlStaffManagedBy(me, staffAlias)];
      // HR Manager sees pending items that still need HR (including while waiting on manager/finance).
      if (!wantHistory && actor.role === 'hr_supervisor') {
        parts.push(`(
          ${alias}.status = 'pending'
          AND COALESCE(${alias}.needs_hr_approval, true) = true
          AND ${alias}.hr_reviewed_by IS NULL
        )`);
      }
      // Financial Manager sees all pending loans so they can tell where each one is waiting.
      if (!wantHistory && actor.role === 'finance_manager' && kind === 'loan') {
        parts.push(`${alias}.status = 'pending'`);
      }
      where.push(`(${parts.join(' OR ')})`);
    }
  }
  return { params, where };
}

function presentStaffRequest(row, actor, kind = null) {
  const managerIds = Array.isArray(row.manager_ids)
    ? row.manager_ids.map(Number).filter((id) => Number.isFinite(id))
    : row.manager_id != null
      ? [Number(row.manager_id)]
      : [];
  const staff = {
    id: row.staff_user_id,
    role: row.role,
    manager_id: row.manager_id,
    manager_ids: managerIds,
  };
  const requestKind =
    kind ||
    (row.leave_type != null ? 'leave' : row.work_date != null ? 'wfh' : row.amount != null ? 'loan' : null);
  const shaped = {
    ...row,
    manager_ids: managerIds,
    request_kind: requestKind,
    approval_mode:
      row.approval_mode ||
      (row.leave_type ? leaveTypeApprovalMode(row.leave_type) : 'all'),
  };
  return {
    ...shaped,
    can_review_slots: eligibleReviewSlots(actor, shaped, staff),
    approval_label: describeRequestApproval(shaped),
  };
}

const REQUEST_LIST_JOINS = `
      JOIN staff_users u ON u.id = r.staff_user_id
      LEFT JOIN staff_users mgr ON mgr.id = u.manager_id
      LEFT JOIN staff_users reviewer ON reviewer.id = r.reviewed_by
      LEFT JOIN staff_users mgr_rev ON mgr_rev.id = r.manager_reviewed_by
      LEFT JOIN staff_users hr_rev ON hr_rev.id = r.hr_reviewed_by
`;

const LOAN_LIST_JOINS = `
      ${REQUEST_LIST_JOINS}
      LEFT JOIN staff_users fin_rev ON fin_rev.id = r.finance_reviewed_by
`;

const REQUEST_LIST_SELECT = `
      r.*,
      u.full_name,
      u.role,
      u.staff_code,
      u.manager_id,
      COALESCE(
        (SELECT array_agg(sm.manager_id ORDER BY sm.manager_id)
         FROM staff_user_managers sm
         WHERE sm.staff_user_id = u.id),
        ARRAY[]::int[]
      ) AS manager_ids,
      mgr.full_name AS manager_name,
      reviewer.full_name AS reviewed_by_name,
      mgr_rev.full_name AS manager_reviewed_by_name,
      hr_rev.full_name AS hr_reviewed_by_name
`;

const LOAN_LIST_SELECT = `
      ${REQUEST_LIST_SELECT},
      fin_rev.full_name AS finance_reviewed_by_name
`;

async function listStaffRequests(req, table) {
  const status = String(req.query.status || '').toLowerCase();
  const kind =
    table === 'staff_loan_requests' ? 'loan' : table === 'staff_wfh_requests' ? 'wfh' : 'leave';
  const history = req.query.history === '1' || req.query.history === 1 || req.query.history === true;
  const { params, where } = requestListScope(req.user, { mine: req.query.mine, kind, history });
  if (['pending', 'approved', 'rejected'].includes(status)) {
    params.push(status);
    where.push(`r.status = $${params.length}`);
  }
  const isLoan = table === 'staff_loan_requests';
  const { rows } = await query(
    `SELECT ${isLoan ? LOAN_LIST_SELECT : REQUEST_LIST_SELECT}
     FROM ${table} r
     ${isLoan ? LOAN_LIST_JOINS : REQUEST_LIST_JOINS}
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END, r.created_at DESC
     LIMIT 500`,
    params
  );
  return rows.map((row) => presentStaffRequest(row, req.user, kind));
}

async function reviewStaffRequest({ table, id, actor, body, onApprove }) {
  const status = String(body?.status || '').toLowerCase();
  const note = body?.review_note ? String(body.review_note).slice(0, 500) : null;
  const kind =
    table === 'staff_loan_requests' ? 'loan' : table === 'staff_wfh_requests' ? 'wfh' : 'leave';
  const isLoan = table === 'staff_loan_requests';
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: existingRows } = await client.query(
      `SELECT r.*, u.role, u.manager_id, u.base_salary, u.full_name,
              COALESCE(
                (SELECT array_agg(sm.manager_id ORDER BY sm.manager_id)
                 FROM staff_user_managers sm
                 WHERE sm.staff_user_id = u.id),
                ARRAY[]::int[]
              ) AS manager_ids
       FROM ${table} r
       JOIN staff_users u ON u.id = r.staff_user_id
       WHERE r.id = $1
       FOR UPDATE OF r`,
      [id]
    );
    const row = existingRows[0];
    if (!row || row.status !== 'pending') {
      await client.query('ROLLBACK');
      const err = new Error('Pending request not found');
      err.status = 404;
      throw err;
    }
    const staff = {
      id: row.staff_user_id,
      role: row.role,
      manager_id: row.manager_id,
      manager_ids: Array.isArray(row.manager_ids)
        ? row.manager_ids.map(Number).filter((id) => Number.isFinite(id))
        : await loadManagerIds(row.staff_user_id),
      base_salary: row.base_salary,
      full_name: row.full_name,
    };
    const next = applyRequestReview({ ...row, request_kind: kind }, actor, status, staff);
    const extra = {};
    if (next.finalized && next.status === 'approved' && onApprove) {
      const fromApprove = await onApprove(client, row, staff);
      if (fromApprove && typeof fromApprove === 'object') {
        Object.assign(extra, fromApprove);
      }
    }
    const managerJustSet = next.manager_reviewed_by && !row.manager_reviewed_by;
    const hrJustSet = next.hr_reviewed_by && !row.hr_reviewed_by;
    const financeJustSet =
      isLoan && next.finance_reviewed_by && !row.finance_reviewed_by;
    const extraCols = Object.keys(extra);
    let sql;
    let params;
    if (isLoan) {
      sql = `UPDATE ${table} SET
         status = $1,
         reviewed_by = $2,
         reviewed_at = now(),
         review_note = COALESCE($3, review_note),
         manager_reviewed_by = $4,
         manager_reviewed_at = CASE WHEN $5 THEN now() ELSE manager_reviewed_at END,
         hr_reviewed_by = $6,
         hr_reviewed_at = CASE WHEN $7 THEN now() ELSE hr_reviewed_at END,
         finance_reviewed_by = $8,
         finance_reviewed_at = CASE WHEN $9 THEN now() ELSE finance_reviewed_at END
         ${extraCols.length ? `, ${extraCols.map((col, i) => `${col} = $${10 + i}`).join(', ')}` : ''}
       WHERE id = $${10 + extraCols.length}
       RETURNING *`;
      params = [
        next.status,
        actor.id,
        note,
        next.manager_reviewed_by,
        managerJustSet,
        next.hr_reviewed_by,
        hrJustSet,
        next.finance_reviewed_by,
        financeJustSet,
        ...extraCols.map((col) => extra[col]),
        id,
      ];
    } else {
      sql = `UPDATE ${table} SET
         status = $1,
         reviewed_by = $2,
         reviewed_at = now(),
         review_note = COALESCE($3, review_note),
         manager_reviewed_by = $4,
         manager_reviewed_at = CASE WHEN $5 THEN now() ELSE manager_reviewed_at END,
         hr_reviewed_by = $6,
         hr_reviewed_at = CASE WHEN $7 THEN now() ELSE hr_reviewed_at END
         ${extraCols.length ? `, ${extraCols.map((col, i) => `${col} = $${8 + i}`).join(', ')}` : ''}
       WHERE id = $${8 + extraCols.length}
       RETURNING *`;
      params = [
        next.status,
        actor.id,
        note,
        next.manager_reviewed_by,
        managerJustSet,
        next.hr_reviewed_by,
        hrJustSet,
        ...extraCols.map((col) => extra[col]),
        id,
      ];
    }
    const { rows } = await client.query(sql, params);
    await client.query('COMMIT');
    notifyRequestReviewed(kind, row, rows[0], actor);
    return presentStaffRequest(
      {
        ...rows[0],
        role: staff.role,
        manager_id: staff.manager_id,
        full_name: staff.full_name,
      },
      actor,
      kind
    );
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      /* ignore */
    }
    throw err;
  } finally {
    client.release();
  }
}

function inclusiveDays(start, end) {
  const a = new Date(`${start}T00:00:00`);
  const b = new Date(`${end}T00:00:00`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime()) || b < a) return NaN;
  return Math.round((b - a) / 86400000) + 1;
}

function periodBounds(year, month) {
  const cycle = payrollCycleBounds(year, month);
  return { from: cycle.from, through: cycle.through, to: cycle.to };
}

function parsePeriod(req) {
  const now = new Date();
  const year = Number(req.query.year || req.body?.year) || now.getFullYear();
  const month = Number(req.query.month || req.body?.month) || now.getMonth() + 1;
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    const err = new Error('Invalid year');
    err.status = 400;
    throw err;
  }
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    const err = new Error('Invalid month');
    err.status = 400;
    throw err;
  }
  return { year, month, ...periodBounds(year, month) };
}

async function loadStaffForHr(staffUserId) {
  const { rows } = await query(
    `SELECT id, role, full_name, staff_code, base_salary, created_at, manager_id,
            COALESCE(leave_casual_days, 0)::int AS leave_casual_days,
            COALESCE(leave_annual_days, 0)::int AS leave_annual_days,
            COALESCE(leave_unpaid_days, 0)::int AS leave_unpaid_days,
            COALESCE(holiday_access, 'auto') AS holiday_access,
            COALESCE(office_attendance_exempt, false) AS office_attendance_exempt,
            COALESCE(days_off, '{}') AS days_off,
            shift_start::text AS shift_start, shift_end::text AS shift_end, pay_basis,
            weekly_hours::float AS weekly_hours, weekly_hours_since::text AS weekly_hours_since
     FROM staff_users WHERE id = $1`,
    [staffUserId]
  );
  if (!rows[0] || rows[0].role === 'owner') {
    const err = new Error('Staff member not found');
    err.status = 404;
    throw err;
  }
  return rows[0];
}

async function pendingLeaveDays(staffUserId, leaveType, exceptId = null) {
  const params = [staffUserId, leaveType];
  let sql = `SELECT COALESCE(SUM(days), 0)::int AS days
             FROM staff_leave_requests
             WHERE staff_user_id = $1 AND leave_type = $2 AND status = 'pending'`;
  if (exceptId) {
    params.push(exceptId);
    sql += ` AND id <> $3`;
  }
  const { rows } = await query(sql, params);
  return Number(rows[0]?.days) || 0;
}

async function paidExcuseUsedInMonth(staffUserId, yearMonth, db = null) {
  const [y, m] = String(yearMonth).split('-').map(Number);
  const { from, to } = payrollCycleBounds(y, m);
  const q = db ? (sql, params) => db.query(sql, params) : query;
  const { rows } = await q(
    `SELECT COUNT(DISTINCT start_date)::int AS cnt
     FROM staff_leave_requests
     WHERE staff_user_id = $1
       AND leave_type IN ('paid_excuse', 'early_leave')
       AND status IN ('pending', 'approved')
       AND start_date >= $2::date
       AND start_date < $3::date`,
    [staffUserId, from, to]
  );
  return Number(rows[0]?.cnt) || 0;
}

/** Excuses allowed in a pay cycle: the standard 2, plus any extra HR granted for that cycle. */
async function excuseAllowance(staffUserId, cycleKey, db = null) {
  const q = db ? (sql, params) => db.query(sql, params) : query;
  try {
    const { rows } = await q(
      `SELECT COALESCE(SUM(extra), 0)::int AS extra FROM staff_excuse_grants WHERE staff_user_id = $1 AND cycle_key = $2`,
      [staffUserId, cycleKey]
    );
    return PAID_EXCUSE_MAX_PER_MONTH + (Number(rows[0]?.extra) || 0);
  } catch (err) {
    if (/staff_excuse_grants/.test(String(err.message))) return PAID_EXCUSE_MAX_PER_MONTH;
    throw err;
  }
}

/** Extra excuses granted per person for one pay cycle (for lists of staff). */
async function excuseGrantsByStaff(cycleKey) {
  try {
    const { rows } = await query(
      `SELECT staff_user_id, SUM(extra)::int AS extra FROM staff_excuse_grants WHERE cycle_key = $1 GROUP BY staff_user_id`,
      [cycleKey]
    );
    return new Map(rows.map((r) => [Number(r.staff_user_id), Number(r.extra) || 0]));
  } catch (err) {
    if (/staff_excuse_grants/.test(String(err.message))) return new Map();
    throw err;
  }
}

async function leaveSnapshot(staffUserId) {
  const staff = await loadStaffForHr(staffUserId);
  const cairo = cairoParts();
  const year = Number(cairo.date.slice(0, 4));
  const yearMonth = payrollCycleKey(payrollCycleForDate(cairo.date));
  const pendingCasual = await pendingLeaveDays(staffUserId, 'casual');
  const pendingAnnual = await pendingLeaveDays(staffUserId, 'annual');
  const paidExcuseUsed = await paidExcuseUsedInMonth(staffUserId, yearMonth);
  const excuseMax = await excuseAllowance(staffUserId, yearMonth);
  const unpaidUnlimited = isUnpaidLeaveUnlimited();
  const rateDaily = dailyRate(staff.base_salary);
  const rateHourly = hourlyRate(staff.base_salary);
  return {
    staff_user_id: staff.id,
    full_name: staff.full_name,
    base_salary: Number(staff.base_salary) || 0,
    daily_rate: rateDaily,
    hourly_rate: rateHourly,
    casual_balance: Number(staff.leave_casual_days) || 0,
    annual_balance: Number(staff.leave_annual_days) || 0,
    unpaid_balance: unpaidUnlimited ? null : Number(staff.leave_unpaid_days) || 0,
    casual_available: Math.max(0, (Number(staff.leave_casual_days) || 0) - pendingCasual),
    annual_available: Math.max(0, (Number(staff.leave_annual_days) || 0) - pendingAnnual),
    unpaid_available: unpaidUnlimited
      ? null
      : Math.max(0, (Number(staff.leave_unpaid_days) || 0) - (await pendingLeaveDays(staffUserId, 'unpaid'))),
    unpaid_unlimited: unpaidUnlimited,
    paid_excuse_used: paidExcuseUsed,
    paid_excuse_remaining: Math.max(0, excuseMax - paidExcuseUsed),
    paid_excuse_max: excuseMax,
    paid_excuse_max_hours: PAID_EXCUSE_MAX_HOURS,
    // Back-compat for older clients
    early_leave_used: paidExcuseUsed,
    early_leave_remaining: Math.max(0, excuseMax - paidExcuseUsed),
    early_leave_max: excuseMax,
    year,
    month: yearMonth,
    holiday_access: staff.holiday_access || 'auto',
    can_request_holidays: canRequestHolidays(staff),
    tenure_months: monthsBetween(staff.created_at, new Date()),
  };
}

async function insertDeduction(db, values) {
  // staff_salary_deductions requires amount > 0; staff with no base salary compute to 0.
  if (!(Number(values[1]) > 0)) return null;
  const q = db ? (sql, params) => db.query(sql, params) : query;
  const { rows } = await q(
    `INSERT INTO staff_salary_deductions
       (staff_user_id, amount, reason, deduction_date, category, created_by,
        arrival_time, notified, daily_rate, days_factor)
     VALUES ($1,$2,$3,$4::date,$5,$6,NULLIF($7, '')::time,$8,$9,$10)
     RETURNING *`,
    values
  );
  return rows[0];
}

function cellKey(staffId, date) {
  return `${staffId}|${String(date).slice(0, 10)}`;
}

function hhMmOrNull(value) {
  const text = String(value || '').trim();
  if (!text) return null;
  const m = text.match(/^(\d{1,2}):(\d{2})/);
  if (!m) return null;
  return `${String(m[1]).padStart(2, '0')}:${m[2]}`;
}

function buildAttendanceWrite({ staff, date, status, checkIn, checkOut, amount, notified, actorId }) {
  const st = String(status || '').trim();
  if (!['on_time', 'late', 'no_show'].includes(st)) {
    const err = new Error('Status must be on time, late, or no show');
    err.status = 400;
    throw err;
  }
  const inTime = hhMmOrNull(checkIn);
  const outTime = hhMmOrNull(checkOut);
  if (st === 'late' && !inTime) {
    const err = new Error('Check-in time is required for a late day');
    err.status = 400;
    throw err;
  }

  let lateComputed = null;
  let absenceComputed = null;
  let deductionAmount = amount;
  const shiftStart = shiftOf(staff).start;
  if (deductionAmount == null || Number.isNaN(Number(deductionAmount))) {
    // Hours per week: no lateness or no-show deductions; the week's hours are settled instead.
    if (st === 'on_time' || isWeeklyHoursStaff(staff)) deductionAmount = 0;
    else if (st === 'late') {
      lateComputed = computeLatenessDeduction(staff.base_salary, inTime, shiftStart);
      deductionAmount = lateComputed.amount;
    } else {
      absenceComputed = computeAbsenceDeduction(staff.base_salary);
      deductionAmount = absenceComputed.amount;
    }
  }
  deductionAmount = roundMoney(Number(deductionAmount) || 0);
  if (deductionAmount < 0) deductionAmount = 0;

  if (st === 'late' && !lateComputed && inTime) {
    lateComputed = computeLatenessDeduction(staff.base_salary, inTime, shiftStart);
  }
  if (st === 'no_show' && !absenceComputed) {
    absenceComputed = computeAbsenceDeduction(staff.base_salary);
  }

  const notifiedFlag = st === 'no_show' ? !!notified : null;
  const cell = mapAttendanceRow({
    staff_user_id: staff.id,
    work_date: date,
    status: st,
    check_in: inTime,
    check_out: outTime,
    deduction_amount: deductionAmount,
    notified: st === 'no_show' ? !!notified : false,
  });

  let deduction = null;
  if (deductionAmount > 0 && st !== 'on_time') {
    if (st === 'late' && lateComputed) {
      deduction = {
        staff_user_id: staff.id,
        amount: deductionAmount,
        reason: `Lateness at ${inTime} (${lateComputed.label})`,
        deduction_date: date,
        category: 'lateness',
        created_by: actorId || null,
        arrival_time: inTime,
        notified: null,
        daily_rate: lateComputed.daily_rate,
        days_factor: lateComputed.factor,
      };
    } else if (absenceComputed) {
      deduction = {
        staff_user_id: staff.id,
        amount: deductionAmount,
        reason: absenceComputed.label,
        deduction_date: date,
        category: 'absence',
        created_by: actorId || null,
        arrival_time: null,
        notified: !!notified,
        daily_rate: absenceComputed.daily_rate,
        days_factor: absenceComputed.factor,
      };
    }
  }

  return {
    cell,
    attendance: {
      staff_user_id: staff.id,
      work_date: date,
      status: st,
      check_in: inTime,
      check_out: outTime,
      deduction_amount: deductionAmount,
      notified: notifiedFlag,
      created_by: actorId || null,
    },
    deduction,
  };
}

async function bulkWriteAttendance(writes) {
  if (!writes.length) return;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const staffIds = writes.map((w) => w.attendance.staff_user_id);
    const dates = writes.map((w) => w.attendance.work_date);
    await client.query(
      `DELETE FROM staff_salary_deductions d
       USING unnest($1::int[], $2::date[]) AS x(staff_user_id, deduction_date)
       WHERE d.staff_user_id = x.staff_user_id
         AND d.deduction_date = x.deduction_date
         AND d.category IN ('lateness', 'absence')`,
      [staffIds, dates]
    );
    await client.query(
      `INSERT INTO staff_attendance
         (staff_user_id, work_date, status, check_in, check_out, deduction_amount, notified, created_by, updated_at)
       SELECT t.staff_user_id, t.work_date::date, t.status,
              NULLIF(t.check_in, '')::time, NULLIF(t.check_out, '')::time,
              t.deduction_amount, t.notified, t.created_by, now()
       FROM unnest(
         $1::int[], $2::date[], $3::text[], $4::text[], $5::text[], $6::float8[], $7::boolean[], $8::int[]
       ) AS t(staff_user_id, work_date, status, check_in, check_out, deduction_amount, notified, created_by)
       ON CONFLICT (staff_user_id, work_date) DO UPDATE SET
         status = EXCLUDED.status,
         check_in = EXCLUDED.check_in,
         check_out = EXCLUDED.check_out,
         deduction_amount = EXCLUDED.deduction_amount,
         notified = EXCLUDED.notified,
         created_by = EXCLUDED.created_by,
         updated_at = now()`,
      [
        writes.map((w) => w.attendance.staff_user_id),
        writes.map((w) => w.attendance.work_date),
        writes.map((w) => w.attendance.status),
        writes.map((w) => w.attendance.check_in),
        writes.map((w) => w.attendance.check_out),
        writes.map((w) => w.attendance.deduction_amount),
        writes.map((w) => w.attendance.notified),
        writes.map((w) => w.attendance.created_by),
      ]
    );
    const deductions = writes.map((w) => w.deduction).filter(Boolean);
    if (deductions.length) {
      await client.query(
        `INSERT INTO staff_salary_deductions
           (staff_user_id, amount, reason, deduction_date, category, created_by,
            arrival_time, notified, daily_rate, days_factor)
         SELECT t.staff_user_id, t.amount, t.reason, t.deduction_date::date, t.category, t.created_by,
                NULLIF(t.arrival_time, '')::time, t.notified, t.daily_rate, t.days_factor
         FROM unnest(
           $1::int[], $2::float8[], $3::text[], $4::date[], $5::text[], $6::int[],
           $7::text[], $8::boolean[], $9::float8[], $10::float8[]
         ) AS t(staff_user_id, amount, reason, deduction_date, category, created_by,
                arrival_time, notified, daily_rate, days_factor)`,
        [
          deductions.map((d) => d.staff_user_id),
          deductions.map((d) => d.amount),
          deductions.map((d) => d.reason),
          deductions.map((d) => d.deduction_date),
          deductions.map((d) => d.category),
          deductions.map((d) => d.created_by),
          deductions.map((d) => d.arrival_time),
          deductions.map((d) => d.notified),
          deductions.map((d) => d.daily_rate),
          deductions.map((d) => d.days_factor),
        ]
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (_) {}
    throw err;
  } finally {
    client.release();
  }
}

function mapAttendanceRow(row) {
  if (!row) return null;
  return {
    staff_user_id: row.staff_user_id,
    work_date: String(row.work_date || '').slice(0, 10),
    status: row.status,
    check_in: row.check_in || null,
    check_out: row.check_out || null,
    deduction_amount: Number(row.deduction_amount) || 0,
    notified: !!row.notified,
    notes: row.notes || '',
  };
}

function cellFromDeduction(row) {
  const category = String(row.category || '').toLowerCase();
  if (category === 'wfh') {
    return {
      staff_user_id: row.staff_user_id,
      work_date: String(row.deduction_date || '').slice(0, 10),
      status: 'wfh',
      leave_type: 'wfh',
      check_in: null,
      check_out: null,
      deduction_amount: Number(row.amount) || 0,
      notified: false,
      notes: row.reason || 'Work from home',
      from_deduction: true,
    };
  }
  const status = category === 'absence' ? 'no_show' : 'late';
  return {
    staff_user_id: row.staff_user_id,
    work_date: String(row.deduction_date || '').slice(0, 10),
    status,
    check_in: row.arrival_time || null,
    check_out: null,
    deduction_amount: Number(row.amount) || 0,
    notified: !!row.notified,
    notes: row.reason || '',
    from_deduction: true,
  };
}

async function clearDayPenalties(staffId, date) {
  await query(
    `DELETE FROM staff_salary_deductions
     WHERE staff_user_id = $1
       AND deduction_date = $2::date
       AND category IN ('lateness', 'absence')`,
    [staffId, date]
  );
}

async function upsertAttendanceRecord({
  staff,
  date,
  status,
  checkIn,
  checkOut,
  amount,
  notified,
  actorId,
}) {
  const st = String(status || '').trim();
  if (!['on_time', 'late', 'no_show', 'day_off'].includes(st)) {
    const err = new Error('Status must be on time, late, no show, or day off');
    err.status = 400;
    throw err;
  }
  const inTime = st === 'day_off' ? null : hhMmOrNull(checkIn);
  const outTime = st === 'day_off' ? null : hhMmOrNull(checkOut);
  if (st === 'late' && !inTime) {
    const err = new Error('Check-in time is required for a late day');
    err.status = 400;
    throw err;
  }

  let deductionAmount = amount;
  const shiftStart = shiftOf(staff).start;
  const emergency = holidayFor(await listEmergencyHolidays(query, date, date), staff, date);
  if (st === 'day_off' || emergency) deductionAmount = 0;
  else if (deductionAmount == null || Number.isNaN(Number(deductionAmount))) {
    // Hours per week: no lateness or no-show deductions; the week's hours are settled instead.
    if (st === 'on_time' || isWeeklyHoursStaff(staff)) deductionAmount = 0;
    else if (st === 'late') {
      deductionAmount = computeLatenessDeduction(staff.base_salary, inTime, shiftStart).amount;
    } else {
      deductionAmount = computeAbsenceDeduction(staff.base_salary).amount;
    }
  }
  deductionAmount = roundMoney(Number(deductionAmount) || 0);
  if (deductionAmount < 0) deductionAmount = 0;

  await query(
    `INSERT INTO staff_attendance
       (staff_user_id, work_date, status, check_in, check_out, deduction_amount, notified, created_by, updated_at)
     VALUES ($1,$2::date,$3,NULLIF($4, '')::time,NULLIF($5, '')::time,$6,$7,$8,now())
     ON CONFLICT (staff_user_id, work_date) DO UPDATE SET
       status = EXCLUDED.status,
       check_in = EXCLUDED.check_in,
       check_out = EXCLUDED.check_out,
       deduction_amount = EXCLUDED.deduction_amount,
       notified = EXCLUDED.notified,
       created_by = EXCLUDED.created_by,
       updated_at = now()`,
    [staff.id, date, st, inTime, outTime, deductionAmount, st === 'no_show' ? !!notified : null, actorId || null]
  );

  await clearDayPenalties(staff.id, date);
  if (deductionAmount > 0 && st !== 'on_time') {
    if (st === 'late') {
      const computed = computeLatenessDeduction(staff.base_salary, inTime, shiftStart);
      await insertDeduction(null, [
        staff.id,
        deductionAmount,
        `Lateness at ${inTime} (${computed.label})`,
        date,
        'lateness',
        actorId || null,
        inTime,
        null,
        computed.daily_rate,
        computed.penalty_type === 'amount' ? null : computed.factor,
      ]);
    } else {
      const computed = computeAbsenceDeduction(staff.base_salary);
      await insertDeduction(null, [
        staff.id,
        deductionAmount,
        computed.label,
        date,
        'absence',
        actorId || null,
        null,
        !!notified,
        computed.daily_rate,
        computed.penalty_type === 'amount' ? null : computed.factor,
      ]);
    }
  }

  return mapAttendanceRow({
    staff_user_id: staff.id,
    work_date: date,
    status: st,
    check_in: inTime,
    check_out: outTime,
    deduction_amount: deductionAmount,
    notified: st === 'no_show' ? !!notified : false,
  });
}

async function deleteAttendanceRecord(staffId, date) {
  await clearDayPenalties(staffId, date);
  await query(
    `DELETE FROM staff_attendance WHERE staff_user_id = $1 AND work_date = $2::date`,
    [staffId, date]
  );
}

function normalizeAttendanceHolidayType(value) {
  let nextType = normalizeExcuseLeaveType(String(value || '').trim());
  if (nextType === 'holiday') nextType = 'annual';
  if (nextType === 'day_off') nextType = 'casual';
  return nextType;
}

function isSingleDayLeave(row) {
  return String(row.start_date || '').slice(0, 10) === String(row.end_date || '').slice(0, 10);
}

async function loadCoveringAttendanceLeaves(staffId, date, db = null) {
  const q = db ? (sql, params) => db.query(sql, params) : query;
  const { rows } = await q(
    `SELECT id, staff_user_id, leave_type,
            start_date::text AS start_date, end_date::text AS end_date,
            start_time::text AS start_time, end_time::text AS end_time,
            COALESCE(days, 1)::float AS days
     FROM staff_leave_requests
     WHERE staff_user_id = $1 AND status = 'approved'
       AND start_date <= $2::date AND end_date >= $2::date`,
    [staffId, date]
  );
  return rows.filter((row) => {
    if (!leaveDoesNotAffectAttendance(row.leave_type)) return true;
    return (
      normalizeExcuseLeaveType(row.leave_type) === 'paid_excuse' &&
      !row.start_time &&
      !row.end_time
    );
  });
}

async function clearWfhForDate(db, staffId, date) {
  await db.query(
    `DELETE FROM staff_salary_deductions
     WHERE staff_user_id = $1 AND deduction_date = $2::date AND category = 'wfh'`,
    [staffId, date]
  );
  await db.query(
    `DELETE FROM staff_wfh_requests
     WHERE staff_user_id = $1 AND work_date = $2::date`,
    [staffId, date]
  );
}

async function removeSingleDayLeavesForDate(db, staff, date) {
  const covering = await loadCoveringAttendanceLeaves(staff.id, date, db);
  for (const leave of covering) {
    if (!isSingleDayLeave(leave)) {
      const err = new Error(
        'This day is part of a multi-day holiday. Change or cancel that leave request first.'
      );
      err.status = 400;
      throw err;
    }
    await reverseLeaveTypeEffects(db, leave, staff.base_salary);
    await db.query(`DELETE FROM staff_leave_requests WHERE id = $1`, [leave.id]);
  }
}

/** 'YYYY-MM-DD' from a date column, whether the driver returns a string or a Date. */
function isoDay(value) {
  if (value instanceof Date) {
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
  }
  return String(value || '').slice(0, 10);
}

/** A staff member's weekly days off (e.g. ["fri"]). */
async function staffDaysOff(db, staffId) {
  const q = db ? (sql, params) => db.query(sql, params) : query;
  const { rows } = await q(`SELECT COALESCE(days_off, '{}') AS days_off FROM staff_users WHERE id = $1`, [staffId]);
  return rows[0]?.days_off || [];
}

async function reverseLeaveTypeEffects(db, row, baseSalary) {
  const q = db ? (sql, params) => db.query(sql, params) : query;
  let fromType = normalizeAttendanceHolidayType(row.leave_type);
  const days = Number(row.days) || inclusiveDays(row.start_date, row.end_date);
  const fromBalanceCol = balanceColumnForLeaveType(fromType);
  if (fromBalanceCol) {
    await q(
      `UPDATE staff_users SET ${fromBalanceCol} = ${fromBalanceCol} + $1, updated_at = now() WHERE id = $2`,
      [days, row.staff_user_id]
    );
  }
  if (fromType === 'unpaid') {
    await q(
      `DELETE FROM staff_salary_deductions
       WHERE staff_user_id = $1
         AND category = 'other'
         AND reason = 'Unpaid leave'
         AND deduction_date >= $2::date
         AND deduction_date <= $3::date`,
      [row.staff_user_id, row.start_date, row.end_date]
    );
  }
}

async function applyLeaveTypeEffects(db, { staffId, leaveType, days, startDate, endDate, baseSalary, actorId }) {
  const q = db ? (sql, params) => db.query(sql, params) : query;
  const toBalanceCol = balanceColumnForLeaveType(leaveType);
  if (toBalanceCol) {
    const { rows: balRows } = await q(
      `SELECT ${toBalanceCol} AS balance FROM staff_users WHERE id = $1 FOR UPDATE`,
      [staffId]
    );
    const balance = Number(balRows[0]?.balance) || 0;
    if (balance < days) {
      const err = new Error(`Not enough ${leaveType} balance (${balance} left, ${days} needed)`);
      err.status = 400;
      throw err;
    }
    await q(
      `UPDATE staff_users SET ${toBalanceCol} = ${toBalanceCol} - $1, updated_at = now() WHERE id = $2`,
      [days, staffId]
    );
  }
  if (leaveType === 'unpaid') {
    const unpaid = computeUnpaidLeaveDeduction(baseSalary);
    for (const date of workingDatesInRange(await staffDaysOff(db, staffId), startDate, endDate)) {
      await insertDeduction(db, [
        staffId,
        unpaid.amount,
        'Unpaid leave',
        date,
        'other',
        actorId || null,
        null,
        null,
        unpaid.daily_rate,
        unpaid.penalty_type === 'amount' ? null : unpaid.factor,
      ]);
    }
  }
}

function holidayAttendanceCell(staff, date, leaveRow, baseSalary) {
  return {
    staff_user_id: staff.id,
    work_date: date,
    status: 'holiday',
    leave_type: leaveRow.leave_type,
    leave_request_id: leaveRow.id,
    start_date: String(leaveRow.start_date).slice(0, 10),
    end_date: String(leaveRow.end_date).slice(0, 10),
    check_in: null,
    check_out: null,
    deduction_amount: leaveDayDeductionAmount(leaveRow.leave_type, baseSalary),
    notified: false,
    notes: '',
  };
}

async function setAttendanceHolidayDay({ staff, date, leaveType, actorId }) {
  const nextType = normalizeAttendanceHolidayType(leaveType);
  const allowed = new Set(EDITABLE_FULL_DAY_LEAVE_TYPES);
  allowed.add('paid_excuse');
  if (!allowed.has(nextType)) {
    const err = new Error('Holiday type must be casual, annual, unpaid, sick, meeting, or excuse');
    err.status = 400;
    throw err;
  }

  const covering = await loadCoveringAttendanceLeaves(staff.id, date);
  const multi = covering.find((leave) => !isSingleDayLeave(leave));
  if (multi) {
    // Only type changes are allowed on multi-day leaves from attendance.
    if (normalizeAttendanceHolidayType(multi.leave_type) === nextType) {
      return holidayAttendanceCell(staff, date, multi, staff.base_salary);
    }
    const err = new Error(
      'This day is part of a multi-day holiday. Use the holiday type editor, or cancel the leave request first.'
    );
    err.status = 400;
    throw err;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await clearWfhForDate(client, staff.id, date);
    for (const leave of covering) {
      await reverseLeaveTypeEffects(client, leave, staff.base_salary);
      await client.query(`DELETE FROM staff_leave_requests WHERE id = $1`, [leave.id]);
    }
    await applyLeaveTypeEffects(client, {
      staffId: staff.id,
      leaveType: nextType,
      days: 1,
      startDate: date,
      endDate: date,
      baseSalary: staff.base_salary,
      actorId,
    });
    await client.query(
      `DELETE FROM staff_salary_deductions
       WHERE staff_user_id = $1
         AND deduction_date = $2::date
         AND category IN ('lateness', 'absence')`,
      [staff.id, date]
    );
    await client.query(
      `DELETE FROM staff_attendance WHERE staff_user_id = $1 AND work_date = $2::date`,
      [staff.id, date]
    );
    const { rows } = await client.query(
      `INSERT INTO staff_leave_requests
         (staff_user_id, leave_type, start_date, end_date, days, reason, status,
          needs_manager_approval, needs_hr_approval,
          manager_reviewed_by, manager_reviewed_at,
          hr_reviewed_by, hr_reviewed_at,
          reviewed_by, reviewed_at, review_note)
       VALUES ($1,$2,$3::date,$3::date,1,$4,'approved',
               false,false,
               $5,now(),
               $5,now(),
               $5,now(),$6)
       RETURNING id, leave_type, start_date::text AS start_date, end_date::text AS end_date`,
      [
        staff.id,
        nextType,
        date,
        'Marked from attendance',
        actorId || null,
        `Attendance holiday · ${nextType}`,
      ]
    );
    await client.query('COMMIT');
    return holidayAttendanceCell(staff, date, rows[0], staff.base_salary);
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (_) {}
    throw err;
  } finally {
    client.release();
  }
}

async function setAttendanceWfhDay({ staff, date, actorId }) {
  const covering = await loadCoveringAttendanceLeaves(staff.id, date);
  if (covering.some((leave) => !isSingleDayLeave(leave))) {
    const err = new Error('This day is part of a multi-day holiday. Cancel that leave request first.');
    err.status = 400;
    throw err;
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const leave of covering) {
      await reverseLeaveTypeEffects(client, leave, staff.base_salary);
      await client.query(`DELETE FROM staff_leave_requests WHERE id = $1`, [leave.id]);
    }
    await client.query(
      `DELETE FROM staff_salary_deductions
       WHERE staff_user_id = $1
         AND deduction_date = $2::date
         AND category IN ('lateness', 'absence')`,
      [staff.id, date]
    );
    await client.query(
      `DELETE FROM staff_attendance WHERE staff_user_id = $1 AND work_date = $2::date`,
      [staff.id, date]
    );
    await clearWfhForDate(client, staff.id, date);
    const computed = computeHalfDayDeduction(staff.base_salary);
    const inserted = await insertDeduction(client, [
      staff.id,
      computed.amount,
      computed.label,
      date,
      'wfh',
      actorId || null,
      null,
      null,
      computed.daily_rate,
      computed.days_factor,
    ]);
    await client.query(
      `INSERT INTO staff_wfh_requests
         (staff_user_id, work_date, reason, status, deduction_id,
          needs_manager_approval, needs_hr_approval,
          manager_reviewed_by, manager_reviewed_at,
          hr_reviewed_by, hr_reviewed_at,
          reviewed_by, reviewed_at, review_note)
       VALUES ($1,$2::date,$3,'approved',$4,
               false, false,
               $5, now(),
               $5, now(),
               $5, now(), $6)`,
      [
        staff.id,
        date,
        'Marked from attendance',
        inserted?.id || null,
        actorId || null,
        'Attendance holiday · work from home',
      ]
    );
    await client.query('COMMIT');
    return {
      staff_user_id: staff.id,
      work_date: date,
      status: 'wfh',
      leave_type: 'wfh',
      check_in: null,
      check_out: null,
      deduction_amount: computed.amount,
      notified: false,
      notes: 'Work from home',
    };
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (_) {}
    throw err;
  } finally {
    client.release();
  }
}

/**
 * An excuse already on file for this day (a timed request or one marked from attendance). Marking the
 * day as an excuse again must reuse it: a second record would use up a second excuse for one day.
 */
async function existingFullDayPaidExcuse(staffId, date) {
  const { rows } = await query(
    `SELECT id, leave_type, start_date::text AS start_date, end_date::text AS end_date
     FROM staff_leave_requests
     WHERE staff_user_id = $1 AND status = 'approved'
       AND leave_type IN ('paid_excuse', 'early_leave')
       AND start_date = $2::date AND end_date = $2::date
     ORDER BY (start_time IS NULL) DESC, id
     LIMIT 1`,
    [staffId, date]
  );
  return rows[0] || null;
}

async function markAttendanceExcuse({ staff, date, checkIn, actorId }) {
  const existing = await existingFullDayPaidExcuse(staff.id, date);
  if (existing) {
    return {
      cell: holidayAttendanceCell(staff, date, existing, staff.base_salary),
      counted_as_late: false,
    };
  }

  const covering = await loadCoveringAttendanceLeaves(staff.id, date);
  const multi = covering.find((leave) => !isSingleDayLeave(leave));
  if (multi) {
    const err = new Error(
      'This day is part of a multi-day holiday. Change or cancel that leave request first.'
    );
    err.status = 400;
    throw err;
  }

  const excuseCycle = payrollCycleKey(payrollCycleForDate(date));
  const used = await paidExcuseUsedInMonth(staff.id, excuseCycle);
  if (used >= (await excuseAllowance(staff.id, excuseCycle))) {
    if (covering.length) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await removeSingleDayLeavesForDate(client, staff, date);
        await client.query('COMMIT');
      } catch (err) {
        try {
          await client.query('ROLLBACK');
        } catch (_) {}
        throw err;
      } finally {
        client.release();
      }
    }
    const cell = await upsertAttendanceRecord({
      staff,
      date,
      status: 'late',
      checkIn: checkIn || minutesToHhMm(shiftOf(staff).start + 16),
      checkOut: null,
      amount: null,
      notified: false,
      actorId,
    });
    return { cell, counted_as_late: true };
  }

  const cell = await setAttendanceHolidayDay({
    staff,
    date,
    leaveType: 'paid_excuse',
    actorId,
  });
  return { cell, counted_as_late: false };
}

/** HR payroll rules are recalculated for unpaid payrolls whenever payroll or a payslip is read. */
async function applyRulesSafely(cycle, staffIds = null) {
  try {
    await applyPayrollRules({ pool, query, ...cycle, staffIds });
  } catch (err) {
    console.error('[hr-rules] could not apply payroll rules', err.message);
  }
}

router.get('/hr/payroll', requireRoles(...HR_ROLES), async (req, res, next) => {
  try {
    const { year, month, from, to, through } = parsePeriod(req);
    await applyRulesSafely({ year, month, from, through });
    const { rows } = await query(
      `SELECT
         u.id AS staff_user_id,
         u.full_name,
         u.role,
         u.staff_code,
         u.is_active,
         COALESCE(u.base_salary, 0)::float AS live_base_salary,
         COALESCE(d.deductions, 0)::float AS live_deductions,
         COALESCE(b.bonuses, 0)::float AS live_bonuses,
         p.id AS payroll_id,
         p.base_salary::float AS paid_base_salary,
         p.deductions::float AS paid_deductions,
         COALESCE(p.bonuses, 0)::float AS paid_bonuses,
         p.net_pay::float AS paid_net_pay,
         p.status AS payroll_status,
         p.paid_at,
         p.notes,
         payer.full_name AS paid_by_name
       FROM staff_users u
       LEFT JOIN (
         SELECT staff_user_id, SUM(amount)::float AS deductions
         FROM staff_salary_deductions
         WHERE deduction_date >= $1::date AND deduction_date < $2::date
         GROUP BY staff_user_id
       ) d ON d.staff_user_id = u.id
       LEFT JOIN (
         SELECT staff_user_id, SUM(amount)::float AS bonuses
         FROM staff_salary_bonuses
         WHERE bonus_date >= $1::date AND bonus_date < $2::date
         GROUP BY staff_user_id
       ) b ON b.staff_user_id = u.id
       LEFT JOIN staff_payroll_entries p
         ON p.staff_user_id = u.id AND p.period_year = $3 AND p.period_month = $4
       LEFT JOIN staff_users payer ON payer.id = p.paid_by
       WHERE u.role NOT IN ('owner', 'admin')
       ORDER BY u.full_name`,
      [from, to, year, month]
    );

    const staff = rows.map((r) => {
      const paid = r.payroll_status === 'paid';
      const base = paid ? Number(r.paid_base_salary) : Number(r.live_base_salary) || 0;
      const deductions = paid ? Number(r.paid_deductions) : Number(r.live_deductions) || 0;
      const bonuses = paid ? Number(r.paid_bonuses) : Number(r.live_bonuses) || 0;
      const net = paid ? Number(r.paid_net_pay) : Math.max(0, roundMoney(base + bonuses - deductions));
      return {
        staff_user_id: r.staff_user_id,
        full_name: r.full_name,
        role: r.role,
        staff_code: r.staff_code,
        is_active: r.is_active,
        base_salary: base,
        bonuses,
        deductions,
        net_pay: net,
        live_deductions: Number(r.live_deductions) || 0,
        live_bonuses: Number(r.live_bonuses) || 0,
        status: paid ? 'paid' : 'unpaid',
        paid_at: r.paid_at,
        paid_by_name: r.paid_by_name,
        notes: r.notes,
        payroll_id: r.payroll_id,
      };
    });

    const active = staff.filter((s) => Number(s.is_active) === 1);
    const visible = req.query.include_inactive === '1' ? staff : active;
    const totals = visible.reduce(
      (acc, s) => {
        acc.base += s.base_salary;
        acc.bonuses += s.bonuses;
        acc.deductions += s.deductions;
        acc.net += s.net_pay;
        if (s.status === 'paid') acc.paid += s.net_pay;
        else acc.unpaid += s.net_pay;
        return acc;
      },
      { base: 0, bonuses: 0, deductions: 0, net: 0, paid: 0, unpaid: 0 }
    );

    res.json({ year, month, from, to, totals, staff: visible });
  } catch (e) {
    next(e);
  }
});

router.post('/hr/payroll/mark-paid', requireRoles(...HR_ROLES), async (req, res, next) => {
  try {
    const { year, month, from, to, through } = parsePeriod(req);
    await applyRulesSafely({ year, month, from, through });
    const ids = Array.isArray(req.body?.staff_user_ids)
      ? req.body.staff_user_ids.map(Number).filter((n) => Number.isInteger(n) && n > 0)
      : [];
    const notes = req.body?.notes ? String(req.body.notes).slice(0, 500) : null;

    const { rows: staffRows } = await query(
      `SELECT
         u.id,
         u.full_name,
         u.staff_code,
         COALESCE(u.base_salary, 0)::float AS base_salary,
         COALESCE(d.deductions, 0)::float AS deductions,
         COALESCE(b.bonuses, 0)::float AS bonuses
       FROM staff_users u
       LEFT JOIN (
         SELECT staff_user_id, SUM(amount)::float AS deductions
         FROM staff_salary_deductions
         WHERE deduction_date >= $1::date AND deduction_date < $2::date
         GROUP BY staff_user_id
       ) d ON d.staff_user_id = u.id
       LEFT JOIN (
         SELECT staff_user_id, SUM(amount)::float AS bonuses
         FROM staff_salary_bonuses
         WHERE bonus_date >= $1::date AND bonus_date < $2::date
         GROUP BY staff_user_id
       ) b ON b.staff_user_id = u.id
       WHERE u.role NOT IN ('owner', 'admin')
         AND u.is_active = 1
         ${ids.length ? `AND u.id = ANY($3::int[])` : ''}`,
      ids.length ? [from, to, ids] : [from, to]
    );

    if (!staffRows.length) {
      return res.status(400).json({ error: 'No matching staff to pay for this period' });
    }

    const paid = [];
    const expenses = [];
    const { postExpenseForPayrollEntry } = require('../../jobs/monthlySalaryExpenses');

    for (const row of staffRows) {
      const base = Number(row.base_salary) || 0;
      const deductions = Number(row.deductions) || 0;
      const bonuses = Number(row.bonuses) || 0;
      const net = Math.max(0, roundMoney(base + bonuses - deductions));
      const { rows } = await query(
        `INSERT INTO staff_payroll_entries (
           staff_user_id, period_year, period_month, base_salary, deductions, bonuses, net_pay,
           status, paid_at, paid_by, notes
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,'paid', now(), $8, $9)
         ON CONFLICT (staff_user_id, period_year, period_month)
         DO UPDATE SET
           base_salary = EXCLUDED.base_salary,
           deductions = EXCLUDED.deductions,
           bonuses = EXCLUDED.bonuses,
           net_pay = EXCLUDED.net_pay,
           status = 'paid',
           paid_at = now(),
           paid_by = EXCLUDED.paid_by,
           notes = COALESCE(EXCLUDED.notes, staff_payroll_entries.notes)
         RETURNING *`,
        [row.id, year, month, base, deductions, bonuses, net, req.user.id, notes]
      );
      paid.push(rows[0]);

      const staffName = row.full_name || row.staff_code || `Staff #${row.id}`;
      try {
        const exp = await postExpenseForPayrollEntry(rows[0], {
          staffName,
          createdBy: req.user.id,
        });
        expenses.push(exp);
      } catch (expErr) {
        console.error('[hr/payroll] salary expense post failed', expErr.message);
        expenses.push({ action: 'error', staff_id: row.id, error: expErr.message });
      }
    }

    res.json({ ok: true, year, month, count: paid.length, entries: paid, expenses });
  } catch (e) {
    next(e);
  }
});

router.get('/hr/my-leave', async (req, res, next) => {
  try {
    if (req.user.role === 'owner') {
      return res.status(403).json({ error: 'Owner accounts do not have staff leave' });
    }
    res.json(await leaveSnapshot(req.user.id));
  } catch (e) {
    next(e);
  }
});

router.get('/hr/payslip', async (req, res, next) => {
  try {
    if (req.user.role === 'owner') {
      return res.status(403).json({ error: 'Owner accounts do not have a staff payslip' });
    }
    const { year, month, from, to, through } = parsePeriod(req);
    let staffUserId = req.user.id;
    if (isHrActor(req.user) && req.query.staff_user_id) {
      staffUserId = Number(req.query.staff_user_id);
    }
    const staff = await loadStaffForHr(staffUserId);
    if (!isHrActor(req.user) && staffUserId !== req.user.id) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    await applyRulesSafely({ year, month, from, through }, [staffUserId]);

    const { rows: payrollRows } = await query(
      `SELECT * FROM staff_payroll_entries
       WHERE staff_user_id = $1 AND period_year = $2 AND period_month = $3`,
      [staffUserId, year, month]
    );
    const payroll = payrollRows[0] || null;
    const paid = payroll?.status === 'paid';
    const adminPreview = isHrActor(req.user) && req.query.staff_user_id;
    if (!adminPreview && staffPayslipWithheld({ year, month, paid, todayIso: cairoParts().date })) {
      return res.json({
        year,
        month,
        from,
        to,
        staff_user_id: staff.id,
        full_name: staff.full_name,
        staff_code: staff.staff_code || null,
        role: staff.role,
        finalized: false,
        status: 'unpaid',
        message: PAYSLIP_PENDING_MESSAGE,
      });
    }

    const { rows: deductionRows } = await query(
      `SELECT id, amount, reason, deduction_date, category, arrival_time, notified, daily_rate, days_factor
       FROM staff_salary_deductions
       WHERE staff_user_id = $1 AND deduction_date >= $2::date AND deduction_date < $3::date
       ORDER BY deduction_date, id`,
      [staffUserId, from, to]
    );
    const { rows: bonusRows } = await query(
      `SELECT id, amount, reason, bonus_date
       FROM staff_salary_bonuses
       WHERE staff_user_id = $1 AND bonus_date >= $2::date AND bonus_date < $3::date
       ORDER BY bonus_date, id`,
      [staffUserId, from, to]
    );
    const split = splitSalaryAdjustments(deductionRows);
    const liveBonuses = roundMoney(bonusRows.reduce((acc, r) => acc + (Number(r.amount) || 0), 0));
    const liveDebits = roundMoney(split.penalties_total + split.deductions_total);
    const base = paid ? Number(payroll.base_salary) || 0 : Number(staff.base_salary) || 0;
    const bonuses = paid ? Number(payroll.bonuses) || liveBonuses : liveBonuses;
    const debits = paid ? Number(payroll.deductions) || liveDebits : liveDebits;
    const net = paid
      ? Number(payroll.net_pay) || 0
      : Math.max(0, roundMoney(base + bonuses - liveDebits));

    res.json({
      year,
      month,
      from,
      to,
      staff_user_id: staff.id,
      full_name: staff.full_name,
      staff_code: staff.staff_code || null,
      role: staff.role,
      daily_rate: dailyRate(staff.base_salary),
      status: paid ? 'paid' : 'unpaid',
      paid_at: payroll?.paid_at || null,
      notes: payroll?.notes || null,
      base_salary: base,
      bonuses,
      penalties: split.penalties_total,
      deductions: split.deductions_total,
      debits,
      net_pay: net,
      bonus_items: bonusRows,
      penalty_items: split.penalties,
      deduction_items: split.deductions,
    });
  } catch (e) {
    next(e);
  }
});

router.get('/hr/salary-bonuses', requireRoles(...HR_ROLES), async (req, res, next) => {
  try {
    const staffId = req.query.staff_user_id ? Number(req.query.staff_user_id) : null;
    const params = [];
    let filter = '';
    if (staffId) {
      params.push(staffId);
      filter = `WHERE b.staff_user_id = $${params.length}`;
    }
    const { rows } = await query(
      `SELECT b.*,
              u.full_name,
              u.role,
              u.staff_code,
              creator.full_name AS created_by_name
       FROM staff_salary_bonuses b
       JOIN staff_users u ON u.id = b.staff_user_id
       LEFT JOIN staff_users creator ON creator.id = b.created_by
       ${filter}
       ORDER BY b.bonus_date DESC, b.id DESC
       LIMIT 500`,
      params
    );
    res.json(rows);
  } catch (e) {
    next(e);
  }
});

router.post('/hr/salary-bonuses', requireRoles(...HR_ROLES), async (req, res, next) => {
  try {
    const b = req.body || {};
    const staffUserId = Number(b.staff_user_id);
    const bonusDate = String(b.bonus_date || b.deduction_date || '').slice(0, 10);
    const amount = parseFloat(b.amount);
    const reason = String(b.reason || '').trim();
    if (!staffUserId || !bonusDate) {
      return res.status(400).json({ error: 'Staff and date are required' });
    }
    if (Number.isNaN(amount) || amount <= 0 || !reason) {
      return res.status(400).json({ error: 'Amount and reason are required' });
    }
    const bonusStaff = await loadStaffForHr(staffUserId);
    if (bonusStaff.role === 'admin') {
      return res.status(403).json({ error: 'CEOs are not on payroll, so they have no bonuses' });
    }
    const { rows } = await query(
      `INSERT INTO staff_salary_bonuses (staff_user_id, amount, reason, bonus_date, created_by)
       VALUES ($1,$2,$3,$4::date,$5)
       RETURNING *`,
      [staffUserId, amount, reason.slice(0, 255), bonusDate, req.user.id]
    );
    res.status(201).json(rows[0]);
  } catch (e) {
    next(e);
  }
});

router.delete('/hr/salary-bonuses/:id', requireRoles(...HR_ROLES), async (req, res, next) => {
  try {
    const { rowCount } = await query(`DELETE FROM staff_salary_bonuses WHERE id = $1`, [req.params.id]);
    if (!rowCount) return res.status(404).json({ error: 'Bonus not found' });
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

router.get('/hr/salary-deductions', requireRoles(...HR_ROLES), async (req, res, next) => {
  try {
    const staffId = req.query.staff_user_id ? Number(req.query.staff_user_id) : null;
    const params = [];
    let filter = '';
    if (staffId) {
      params.push(staffId);
      filter = `WHERE d.staff_user_id = $${params.length}`;
    }
    const { rows } = await query(
      `SELECT d.*,
              u.full_name,
              u.role,
              u.staff_code,
              creator.full_name AS created_by_name
       FROM staff_salary_deductions d
       JOIN staff_users u ON u.id = d.staff_user_id
       LEFT JOIN staff_users creator ON creator.id = d.created_by
       ${filter}
       ORDER BY d.deduction_date DESC, d.id DESC
       LIMIT 500`,
      params
    );
    res.json(rows);
  } catch (e) {
    next(e);
  }
});

router.post('/hr/salary-deductions', requireRoles(...HR_ROLES), async (req, res, next) => {
  try {
    const b = req.body || {};
    const staffUserId = Number(b.staff_user_id);
    const deductionDate = String(b.deduction_date || '').slice(0, 10);
    let category = String(b.category || b.kind || 'other').trim() || 'other';
    if (category === 'delay') category = 'other';
    const allowed = new Set(['performance', 'advance', 'other', 'penalty']);
    if (!staffUserId || !deductionDate) {
      return res.status(400).json({ error: 'Staff and date are required' });
    }
    if (!allowed.has(category)) {
      return res.status(400).json({ error: 'Invalid deduction category' });
    }

    const staff = await loadStaffForHr(staffUserId);
    if (staff.role === 'admin') {
      return res.status(403).json({ error: 'CEOs are not on payroll, so they have no deductions' });
    }
    let amount;
    let reason = String(b.reason || '').trim();
    let arrivalTime = null;
    let notified = null;
    let rate = dailyRate(staff.base_salary);
    let factor = null;

    amount = parseFloat(b.amount);
    if (Number.isNaN(amount) || amount <= 0 || !reason) {
      return res.status(400).json({ error: 'Amount and reason are required' });
    }

    const { rows } = await query(
      `INSERT INTO staff_salary_deductions
         (staff_user_id, amount, reason, deduction_date, category, created_by,
          arrival_time, notified, daily_rate, days_factor)
       VALUES ($1,$2,$3,$4::date,$5,$6,NULLIF($7, '')::time,$8,$9,$10)
       RETURNING *`,
      [
        staffUserId,
        amount,
        reason,
        deductionDate,
        category,
        req.user.id,
        arrivalTime,
        notified,
        rate,
        factor,
      ]
    );
    res.status(201).json({ ...rows[0], daily_rate: rate, days_factor: factor });
  } catch (e) {
    next(e);
  }
});

router.put('/hr/salary-deductions/:id', requireRoles('admin', 'hr', 'hr_supervisor'), async (req, res, next) => {
  try {
    const b = req.body || {};
    const { rows: existing } = await query(
      `SELECT id, category FROM staff_salary_deductions WHERE id = $1`,
      [req.params.id]
    );
    if (!existing[0]) return res.status(404).json({ error: 'Deduction not found' });

    const deductionDate = String(b.deduction_date || '').slice(0, 10);
    const amount = parseFloat(b.amount);
    const reason = String(b.reason || '').trim();
    if (!deductionDate) return res.status(400).json({ error: 'Date is required' });
    if (Number.isNaN(amount) || amount <= 0 || !reason) {
      return res.status(400).json({ error: 'Amount and reason are required' });
    }

    const manual = new Set(['performance', 'advance', 'other', 'penalty']);
    let category = existing[0].category;
    const requested = String(b.category || '').trim();
    if (requested && requested !== category) {
      if (!manual.has(category) || !manual.has(requested)) {
        return res.status(400).json({ error: 'This deduction type cannot be changed' });
      }
      category = requested;
    }

    const { rows } = await query(
      `UPDATE staff_salary_deductions
         SET amount = $2, reason = $3, deduction_date = $4::date, category = $5
       WHERE id = $1
       RETURNING *`,
      [req.params.id, amount, reason, deductionDate, category]
    );
    res.json(rows[0]);
  } catch (e) {
    next(e);
  }
});

router.delete('/hr/salary-deductions/:id', requireRoles(...HR_ROLES), async (req, res, next) => {
  try {
    const { rowCount } = await query(`DELETE FROM staff_salary_deductions WHERE id = $1`, [
      req.params.id,
    ]);
    if (!rowCount) return res.status(404).json({ error: 'Deduction not found' });
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

router.get('/hr/requests-history', async (req, res, next) => {
  try {
    if (!canSeeRequestHistory(req.user)) {
      return res.status(403).json({ error: 'You cannot view request history' });
    }
    const status = String(req.query.status || 'all').toLowerCase();
    const kindFilter = String(req.query.kind || 'all').toLowerCase();
    const historyReq = { ...req, query: { ...req.query, history: '1', mine: undefined } };

    const loads = [];
    if (kindFilter === 'all' || kindFilter === 'holiday' || kindFilter === 'leave') {
      loads.push(
        listStaffRequests(
          { ...historyReq, query: { ...historyReq.query, status: status === 'all' ? undefined : status } },
          'staff_leave_requests'
        ).then((rows) => rows.map((r) => ({ ...r, history_kind: 'holiday' })))
      );
    }
    if (kindFilter === 'all' || kindFilter === 'wfh') {
      loads.push(
        listStaffRequests(
          { ...historyReq, query: { ...historyReq.query, status: status === 'all' ? undefined : status } },
          'staff_wfh_requests'
        ).then((rows) => rows.map((r) => ({ ...r, history_kind: 'wfh' })))
      );
    }
    if (kindFilter === 'all' || kindFilter === 'loans' || kindFilter === 'loan') {
      loads.push(
        listStaffRequests(
          { ...historyReq, query: { ...historyReq.query, status: status === 'all' ? undefined : status } },
          'staff_loan_requests'
        ).then((rows) => rows.map((r) => ({ ...r, history_kind: 'loan' })))
      );
    }

    const groups = await Promise.all(loads);
    const items = groups
      .flat()
      .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))
      .slice(0, 500);

    res.json({ items });
  } catch (e) {
    next(e);
  }
});

const REQUEST_CATEGORIES = ['holiday', 'excuse', 'mission', 'wfh', 'loan'];

/**
 * Live counts for the sidebar and the Requests page:
 * - review: requests waiting for this person's decision, by type;
 * - mine: this person's own pending requests, by type, and decisions they haven't opened yet.
 */
router.get('/hr/requests/counts', async (req, res, next) => {
  try {
    if (req.user.role === 'owner') return res.status(403).json({ error: 'Forbidden' });
    const blank = () => Object.fromEntries(REQUEST_CATEGORIES.map((c) => [c, 0]));
    const review = blank();
    const mine = blank();
    const tables = [
      ['staff_leave_requests', 'leave'],
      ['staff_wfh_requests', 'wfh'],
      ['staff_loan_requests', 'loan'],
    ];
    const lists = await Promise.all(
      tables.map(([table]) => listStaffRequests({ user: req.user, query: { status: 'pending' } }, table))
    );
    lists.forEach((rows, i) => {
      const kind = tables[i][1];
      for (const row of rows) {
        const cat = requestCategory(kind, row.leave_type);
        if (String(row.staff_user_id) === String(req.user.id)) mine[cat] += 1;
        else if ((row.can_review_slots || []).length) review[cat] += 1;
      }
    });
    const { rows: unseen } = await query(
      `SELECT COUNT(*)::int AS n FROM notifications
       WHERE user_id = $1 AND COALESCE(is_read, 0) = 0
         AND type IN ('request_approved', 'request_rejected', 'request_progress')`,
      [req.user.id]
    );
    const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
    res.json({
      review: { ...review, total: sum(review) },
      mine: { ...mine, total: sum(mine) },
      unseen_decisions: Number(unseen[0]?.n) || 0,
    });
  } catch (e) {
    next(e);
  }
});

/** Mark the requester's "your request was approved/rejected" notifications as seen. */
router.post('/hr/requests/seen', async (req, res, next) => {
  try {
    await query(
      `UPDATE notifications SET is_read = 1
       WHERE user_id = $1 AND COALESCE(is_read, 0) = 0
         AND type IN ('request_approved', 'request_rejected', 'request_progress')`,
      [req.user.id]
    );
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

/**
 * The signed-in person's own month: working days and days off, their shift, attendance so far,
 * and every holiday, excuse, mission and work-from-home day (pending or approved) on it.
 */
router.get('/hr/my-schedule', async (req, res, next) => {
  try {
    if (req.user.role === 'owner') return res.status(403).json({ error: 'Forbidden' });
    const today = cairoParts().date;
    const { schedulePeriod, scheduleMonthFor } = require('../../lib/schedulePeriod');
    const month = /^\d{4}-\d{2}$/.test(String(req.query.month || '')) ? String(req.query.month) : scheduleMonthFor(today);
    // Payroll cycle: the "December" schedule runs 26 Nov → 25 Dec.
    const { from, to } = schedulePeriod(month);

    const { rows: staffRows } = await query(
      `SELECT id, full_name, role, COALESCE(days_off, '{}') AS days_off,
              COALESCE(office_attendance_exempt, false) AS office_attendance_exempt,
              COALESCE(base_salary, 0)::float AS base_salary,
              shift_start::text AS shift_start, shift_end::text AS shift_end, pay_basis,
              weekly_hours::float AS weekly_hours, weekly_hours_since::text AS weekly_hours_since
       FROM staff_users WHERE id = $1`,
      [req.user.id]
    );
    const me = staffRows[0];
    if (!me) return res.status(404).json({ error: 'Staff member not found' });
    const office = hasOfficeAttendance(me.role) && !me.office_attendance_exempt;

    const [leaves, wfh, attendance] = await Promise.all([
      query(
        `SELECT id, leave_type, start_date::text AS start_date, end_date::text AS end_date,
                start_time::text AS start_time, end_time::text AS end_time, hours, days, status, reason
         FROM staff_leave_requests
         WHERE staff_user_id = $1 AND status IN ('pending', 'approved')
           AND start_date <= $3::date AND end_date >= $2::date`,
        [me.id, from, to]
      ),
      query(
        `SELECT id, work_date::text AS work_date, status, reason
         FROM staff_wfh_requests
         WHERE staff_user_id = $1 AND status IN ('pending', 'approved')
           AND work_date BETWEEN $2::date AND $3::date`,
        [me.id, from, to]
      ),
      office
        ? query(
            `SELECT work_date::text AS work_date, status, check_in::text AS check_in, check_out::text AS check_out
             FROM staff_attendance
             WHERE staff_user_id = $1 AND work_date BETWEEN $2::date AND $3::date`,
            [me.id, from, to]
          )
        : Promise.resolve({ rows: [] }),
    ]);
    const attendanceByDay = new Map(attendance.rows.map((r) => [r.work_date, r]));
    const emergencies = await listEmergencyHolidays(query, from, to);
    const hoursDone = office && isWeeklyHoursStaff(me)
      ? await hoursMetDaysOffInRange(query, me, from, to).catch(() => new Set())
      : new Set();

    const days = enumerateDateRange(from, to).map((date) => {
      const items = [];
      for (const l of leaves.rows) {
        if (l.start_date <= date && l.end_date >= date) {
          items.push({
            kind: 'leave',
            id: l.id,
            category: requestCategory('leave', l.leave_type),
            leave_type: normalizeExcuseLeaveType(l.leave_type),
            status: l.status,
            start_time: l.start_time ? l.start_time.slice(0, 5) : null,
            end_time: l.end_time ? l.end_time.slice(0, 5) : null,
            hours: l.hours != null ? Number(l.hours) : null,
            start_date: l.start_date,
            end_date: l.end_date,
            reason: l.reason,
          });
        }
      }
      for (const w of wfh.rows) {
        if (w.work_date === date) items.push({ kind: 'wfh', id: w.id, category: 'wfh', status: w.status, reason: w.reason });
      }
      const a = attendanceByDay.get(date);
      const emergency = holidayFor(emergencies, me, date);
      return {
        date,
        day_off: isScheduledDayOff(me.days_off, date) || hoursDone.has(date),
        hours_done: hoursDone.has(date),
        emergency_holiday: emergency ? { id: emergency.id, reason: emergency.reason || 'Emergency holiday' } : null,
        attendance: a
          ? { status: a.status, check_in: a.check_in ? a.check_in.slice(0, 5) : null, check_out: a.check_out ? a.check_out.slice(0, 5) : null }
          : null,
        items,
      };
    });

    res.json({
      month,
      period: { from, to },
      today,
      office_attendance: office,
      days_off: me.days_off || [],
      shift: office ? { start: shiftOf(me).startText, end: shiftOf(me).endText } : null,
      pay_basis: isWeeklyHoursStaff(me) ? 'weekly_hours' : 'shift',
      weekly_hours: isWeeklyHoursStaff(me) ? Number(me.weekly_hours) : null,
      week: office && isWeeklyHoursStaff(me)
        ? await weekSummary(query, me, today).then((w) => ({
            from: w.from, to: w.to, required_hours: w.required_hours, worked_hours: w.worked_hours, short_hours: w.short_hours,
          })).catch(() => null)
        : null,
      can_request_wfh: canRequestWfh(me.role),
      days,
    });
  } catch (e) {
    next(e);
  }
});

router.get('/hr/leave-requests', async (req, res, next) => {
  try {
    res.json(await listStaffRequests(req, 'staff_leave_requests'));
  } catch (e) {
    next(e);
  }
});

router.post('/hr/leave-requests', async (req, res, next) => {
  try {
    if (req.user.role === 'admin') {
      return res.status(403).json({ error: 'Admins do not request holidays' });
    }
    const b = req.body || {};
    let leaveType = normalizeExcuseLeaveType(String(b.leave_type || 'casual').trim() || 'casual');
    // There is one excuse type now (max 2 per payroll month); older clients may still send the paid/unpaid names.
    if (leaveType === 'excuse' || leaveType === 'unpaid_excuse') leaveType = 'paid_excuse';
    if (leaveType === 'holiday') leaveType = 'annual';
    if (leaveType === 'day_off') leaveType = 'casual';
    const start = String(b.start_date || '').slice(0, 10);
    const end = String(b.end_date || start).slice(0, 10);
    const reason = String(b.reason || '').trim();
    const allowed = new Set([
      'casual',
      'annual',
      'paid_excuse',
      'sick',
      'unpaid',
      'mission',
    ]);
    if (!allowed.has(leaveType)) {
      return res.status(400).json({ error: 'Invalid leave type' });
    }
    const isExcuse = isExcuseLeaveType(leaveType);
    const isMission = leaveType === 'mission';
    const isTimed = isExcuse || isMission;
    const calendarDays = isTimed ? 1 : inclusiveDays(start, end);
    if (!start || !end || !Number.isFinite(calendarDays) || calendarDays < 1) {
      return res.status(400).json({ error: 'Valid start and end dates are required' });
    }
    if (isTimed && start !== end) {
      return res.status(400).json({
        error: isMission ? 'Missions are for a single day' : 'Excuses are for a single day',
      });
    }
    if (isMission && !reason) {
      return res.status(400).json({ error: 'A note is required for mission requests' });
    }

    let excuseWindow = null;
    if (isExcuse) {
      excuseWindow = assertExcuseWindow(leaveType, b.start_time, b.end_time);
    } else if (isMission) {
      excuseWindow = assertMissionWindow(b.start_time, b.end_time);
    }

    let staffUserId = req.user.id;
    if (isHrActor(req.user) && b.staff_user_id) {
      staffUserId = Number(b.staff_user_id);
    }
    if (req.user.role === 'owner') {
      return res.status(403).json({ error: 'Owner accounts cannot request staff holidays' });
    }

    const targetStaff = await loadStaffForHr(staffUserId);
    assertCanTargetBenefits(targetStaff);
    if (leaveTypeRequiresHolidayAccess(leaveType) && !canRequestHolidays(targetStaff)) {
      return res.status(403).json({
        error:
          'Paid holiday requests are not enabled for this account yet. Access opens automatically after 6 months, or HR can grant it earlier. Unpaid leave, excuses, and missions can be requested now.',
      });
    }

    // Only working days count: the person's weekly days off inside the range are not leave days.
    const days = isTimed ? 1 : workingDatesInRange(targetStaff.days_off, start, end).length;
    if (!isTimed && days < 1) {
      return res.status(400).json({ error: 'Those dates are all scheduled days off, so no leave is needed' });
    }

    // The same day can't be requested twice (a double tap, or a second request for dates already off).
    const { rows: overlapping } = await query(
      `SELECT leave_type, start_date::text AS start_date, end_date::text AS end_date, status,
              (start_time IS NOT NULL AND end_time IS NOT NULL) AS timed
       FROM staff_leave_requests
       WHERE staff_user_id = $1 AND status IN ('pending', 'approved')
         AND start_date <= $3::date AND end_date >= $2::date`,
      [staffUserId, start, end]
    );
    // One leave per day: a holiday can't share a day with any other request.
    const clash = overlapping.find((o) => {
      const oFullDay = !o.timed;
      if (!isTimed) return true; // a holiday on a day that already has a holiday, excuse or mission
      if (oFullDay) return true; // an excuse or mission on a day already off
      // A second excuse (or a second mission) the same day.
      return isExcuse ? isExcuseLeaveType(normalizeExcuseLeaveType(o.leave_type)) : o.leave_type === 'mission';
    });
    if (clash) {
      return res.status(409).json({
        error: `There is already a ${clash.status} ${String(clash.leave_type).replace('_', ' ')} request for ${clash.start_date === clash.end_date ? clash.start_date : `${clash.start_date} to ${clash.end_date}`}`,
      });
    }

    const snap = await leaveSnapshot(staffUserId);
    if (leaveType === 'casual' && days > snap.casual_available) {
      return res.status(400).json({
        error: `Not enough casual leave (${snap.casual_available} day${snap.casual_available === 1 ? '' : 's'} left)`,
      });
    }
    if (leaveType === 'annual' && days > snap.annual_available) {
      return res.status(400).json({
        error: `Not enough annual leave (${snap.annual_available} day${snap.annual_available === 1 ? '' : 's'} left)`,
      });
    }
    if (leaveType === 'paid_excuse' && snap.paid_excuse_remaining < 1) {
      return res.status(400).json({
        error: `You’ve used all ${snap.paid_excuse_max} excuses for this month (the 26th to the 25th)`,
      });
    }

    const policy = leaveApprovalPolicy(leaveType, targetStaff.role);
    if (!policy.canRequest) {
      return res.status(403).json({ error: 'This role cannot request holidays' });
    }
    const client = await pool.connect();
    let created;
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        `INSERT INTO staff_leave_requests
           (staff_user_id, leave_type, start_date, end_date, days, reason, status,
            needs_manager_approval, needs_hr_approval, start_time, end_time, hours)
         VALUES ($1,$2,$3::date,$4::date,$5,$6,'pending',$7,$8,$9::time,$10::time,$11)
         RETURNING *`,
        [
          staffUserId,
          leaveType,
          start,
          isTimed ? start : end,
          days,
          reason || null,
          policy.needsManager,
          policy.needsHr,
          excuseWindow?.start_time || null,
          excuseWindow?.end_time || null,
          excuseWindow?.hours ?? null,
        ]
      );
      created = rows[0];
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
    notifyRequestSubmitted('leave', created);

    res.status(201).json(
      presentStaffRequest(
        {
          ...created,
          full_name: targetStaff.full_name,
          role: targetStaff.role,
          staff_code: targetStaff.staff_code,
          manager_id: targetStaff.manager_id,
          approval_mode: policy.approvalMode,
        },
        req.user
      )
    );
  } catch (e) {
    next(e);
  }
});

/** What approving a holiday or excuse does: checks overlaps and limits, charges balances, adds unpaid deductions. */
async function leaveApprovalEffects(client, row, staff, actorId) {
    const fullDay = !(row.start_time && row.end_time) && !leaveDoesNotAffectAttendance(row.leave_type);
    if (fullDay) {
      // One leave per day: refuse if another approved holiday already covers any of these days.
      const { rows: taken } = await client.query(
        `SELECT start_date::text AS start_date, end_date::text AS end_date, leave_type FROM staff_leave_requests
         WHERE staff_user_id = $1 AND status = 'approved' AND id <> $2
           AND start_date <= $4::date AND end_date >= $3::date
           AND NOT (start_time IS NOT NULL AND end_time IS NOT NULL)
         LIMIT 1`,
        [row.staff_user_id, row.id, row.start_date, row.end_date]
      );
      if (taken[0]) {
        const err = new Error(
          `These dates already have an approved ${taken[0].leave_type} holiday (${taken[0].start_date} to ${taken[0].end_date}). Reject this duplicate instead.`
        );
        err.status = 409;
        throw err;
      }
      // Only working days are charged (requests made before this fix stored calendar days).
      const daysOff = await staffDaysOff(client, row.staff_user_id);
      const working = workingDatesInRange(daysOff, isoDay(row.start_date), isoDay(row.end_date)).length;
      if (working >= 1 && working !== Number(row.days)) {
        await client.query(`UPDATE staff_leave_requests SET days = $2 WHERE id = $1`, [row.id, working]);
        row.days = working;
      }
    }
    if (row.leave_type === 'casual' || row.leave_type === 'annual') {
      const col = row.leave_type === 'casual' ? 'leave_casual_days' : 'leave_annual_days';
      const { rows: staffRows } = await client.query(
        `SELECT ${col} AS balance FROM staff_users WHERE id = $1 FOR UPDATE`,
        [row.staff_user_id]
      );
      const balance = Number(staffRows[0]?.balance) || 0;
      if (balance < Number(row.days)) {
        const err = new Error(
          `Not enough ${row.leave_type} balance to approve (${balance} left, ${row.days} needed)`
        );
        err.status = 400;
        throw err;
      }
      await client.query(
        `UPDATE staff_users SET ${col} = ${col} - $1, updated_at = now() WHERE id = $2`,
        [row.days, row.staff_user_id]
      );
    }
    if (row.leave_type === 'unpaid') {
      const unpaid = computeUnpaidLeaveDeduction(staff.base_salary);
      for (const date of workingDatesInRange(await staffDaysOff(client, row.staff_user_id), isoDay(row.start_date), isoDay(row.end_date))) {
        await insertDeduction(client, [
          row.staff_user_id,
          unpaid.amount,
          'Unpaid leave',
          date,
          'other',
          actorId,
          null,
          null,
          unpaid.daily_rate,
          unpaid.penalty_type === 'amount' ? null : unpaid.factor,
        ]);
      }
    }
    if (row.leave_type === 'unpaid_excuse') {
      const hours = Number(row.hours) || 0;
      const unpaid = computeUnpaidExcuseDeduction(staff.base_salary, hours);
      if (unpaid.amount > 0) {
        await insertDeduction(client, [
          row.staff_user_id,
          unpaid.amount,
          `Unpaid excuse (${row.start_time || ''}–${row.end_time || ''}, ${hours}h)`,
          row.start_date,
          'other',
          actorId,
          null,
          null,
          unpaid.daily_rate,
          unpaid.hours,
        ]);
      }
    }
    if (row.leave_type === 'paid_excuse' || row.leave_type === 'early_leave') {
      const cycle = payrollCycleForDate(row.start_date);
      const { rows: usedRows } = await client.query(
        `SELECT COUNT(DISTINCT start_date)::int AS cnt
         FROM staff_leave_requests
         WHERE staff_user_id = $1
           AND leave_type IN ('paid_excuse', 'early_leave')
           AND status IN ('pending', 'approved')
           AND start_date >= $2::date
           AND start_date < $3::date
           AND id <> $4
           AND start_date <> $5::date`,
        [row.staff_user_id, cycle.from, cycle.to, row.id, isoDay(row.start_date)]
      );
      const used = Number(usedRows[0]?.cnt) || 0;
      const allowed = await excuseAllowance(row.staff_user_id, payrollCycleKey(cycle), client);
      if (used + 1 > allowed) {
        const err = new Error(
          `Excuse limit reached (maximum ${allowed} this month, 26th–25th)`
        );
        err.status = 400;
        throw err;
      }
    }
}

router.post('/hr/leave-requests/:id/review', async (req, res, next) => {
  try {
    const updated = await reviewStaffRequest({
      table: 'staff_leave_requests',
      id: req.params.id,
      actor: req.user,
      body: req.body,
      onApprove: (client, row, staff) => leaveApprovalEffects(client, row, staff, req.user.id),
    });
    res.json(updated);
  } catch (e) {
    next(e);
  }
});

const EDITABLE_FULL_DAY_LEAVE_TYPES = new Set(['casual', 'annual', 'unpaid', 'sick', 'meeting']);

function balanceColumnForLeaveType(leaveType) {
  if (leaveType === 'casual') return 'leave_casual_days';
  if (leaveType === 'annual') return 'leave_annual_days';
  return null;
}

/**
 * Change leave_type on an approved full-day holiday (e.g. unpaid → casual/annual).
 * Reverses/applies balance debits and unpaid salary deductions for the whole request range.
 */
router.patch('/hr/leave-requests/:id/type', requireRoles(...HR_ROLES), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    let nextType = normalizeExcuseLeaveType(String(req.body?.leave_type || '').trim());
    if (nextType === 'holiday') nextType = 'annual';
    if (nextType === 'day_off') nextType = 'casual';
    if (!EDITABLE_FULL_DAY_LEAVE_TYPES.has(nextType)) {
      return res.status(400).json({
        error: 'Holiday type must be casual, annual, unpaid, sick, or meeting',
      });
    }
    if (isExcuseLeaveType(nextType)) {
      return res.status(400).json({ error: 'Cannot convert a full-day holiday into an excuse' });
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        `SELECT r.*, u.role, u.manager_id, u.base_salary, u.full_name,
                u.leave_casual_days, u.leave_annual_days,
                COALESCE(
                  (SELECT array_agg(sm.manager_id ORDER BY sm.manager_id)
                   FROM staff_user_managers sm
                   WHERE sm.staff_user_id = u.id),
                  ARRAY[]::int[]
                ) AS manager_ids
         FROM staff_leave_requests r
         JOIN staff_users u ON u.id = r.staff_user_id
         WHERE r.id = $1
         FOR UPDATE OF r, u`,
        [id]
      );
      const row = rows[0];
      if (!row) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Leave request not found' });
      }
      if (row.status !== 'approved') {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Only approved holidays can change type here' });
      }
      if (isExcuseLeaveType(row.leave_type)) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Excuses cannot be edited from the attendance holiday cell' });
      }

      let fromType = normalizeExcuseLeaveType(row.leave_type);
      if (fromType === 'holiday') fromType = 'annual';
      if (fromType === 'day_off') fromType = 'casual';
      if (fromType === nextType) {
        await client.query('COMMIT');
        return res.json(
          presentStaffRequest(
            {
              ...row,
              role: row.role,
              manager_id: row.manager_id,
              full_name: row.full_name,
            },
            req.user,
            'leave'
          )
        );
      }

      const days = Number(row.days) || inclusiveDays(row.start_date, row.end_date);

      const fromBalanceCol = balanceColumnForLeaveType(fromType);
      const toBalanceCol = balanceColumnForLeaveType(nextType);

      // Restore balance if leaving a paid balance type.
      if (fromBalanceCol) {
        await client.query(
          `UPDATE staff_users SET ${fromBalanceCol} = ${fromBalanceCol} + $1, updated_at = now() WHERE id = $2`,
          [days, row.staff_user_id]
        );
      }
      // Remove unpaid leave deductions for this range.
      if (fromType === 'unpaid') {
        await client.query(
          `DELETE FROM staff_salary_deductions
           WHERE staff_user_id = $1
             AND category = 'other'
             AND reason = 'Unpaid leave'
             AND deduction_date >= $2::date
             AND deduction_date <= $3::date`,
          [row.staff_user_id, row.start_date, row.end_date]
        );
      }

      // Debit new paid balance type.
      if (toBalanceCol) {
        const { rows: balRows } = await client.query(
          `SELECT ${toBalanceCol} AS balance FROM staff_users WHERE id = $1 FOR UPDATE`,
          [row.staff_user_id]
        );
        const balance = Number(balRows[0]?.balance) || 0;
        if (balance < days) {
          const err = new Error(
            `Not enough ${nextType} balance (${balance} left, ${days} needed)`
          );
          err.status = 400;
          throw err;
        }
        await client.query(
          `UPDATE staff_users SET ${toBalanceCol} = ${toBalanceCol} - $1, updated_at = now() WHERE id = $2`,
          [days, row.staff_user_id]
        );
      }
      // Add unpaid deductions for the range.
      if (nextType === 'unpaid') {
        const unpaid = computeUnpaidLeaveDeduction(row.base_salary);
        for (const date of workingDatesInRange(await staffDaysOff(client, row.staff_user_id), isoDay(row.start_date), isoDay(row.end_date))) {
          await insertDeduction(client, [
            row.staff_user_id,
            unpaid.amount,
            'Unpaid leave',
            date,
            'other',
            req.user.id,
            null,
            null,
            unpaid.daily_rate,
            unpaid.penalty_type === 'amount' ? null : unpaid.factor,
          ]);
        }
      }

      const { rows: updatedRows } = await client.query(
        `UPDATE staff_leave_requests
         SET leave_type = $2,
             review_note = COALESCE($3, review_note),
             reviewed_by = $4,
             reviewed_at = now()
         WHERE id = $1
         RETURNING *`,
        [
          id,
          nextType,
          req.body?.review_note
            ? String(req.body.review_note).slice(0, 500)
            : `Type changed from ${fromType} to ${nextType}`,
          req.user.id,
        ]
      );
      await client.query('COMMIT');

      res.json(
        presentStaffRequest(
          {
            ...updatedRows[0],
            role: row.role,
            manager_id: row.manager_id,
            full_name: row.full_name,
            manager_ids: row.manager_ids,
          },
          req.user,
          'leave'
        )
      );
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {
        /* ignore */
      }
      throw err;
    } finally {
      client.release();
    }
  } catch (e) {
    next(e);
  }
});

router.get('/hr/loans', async (req, res, next) => {
  try {
    if (req.user.role === 'owner') return res.status(403).json({ error: 'Forbidden' });
    res.json(await listStaffRequests(req, 'staff_loan_requests'));
  } catch (e) {
    next(e);
  }
});

router.post('/hr/loans', async (req, res, next) => {
  try {
    const amount = parseFloat(req.body?.amount);
    const reason = String(req.body?.reason || '').trim();
    if (!(amount > 0) || !reason) {
      return res.status(400).json({ error: 'Amount and reason are required' });
    }
    let staffUserId = req.user.id;
    if (isHrActor(req.user) && req.body?.staff_user_id) {
      staffUserId = Number(req.body.staff_user_id);
    }
    const target = await loadStaffForHr(staffUserId);
    assertCanTargetLoan(target);
    const policy = loanRequestPolicy(target.role);
    const { rows } = await query(
      `INSERT INTO staff_loan_requests
         (staff_user_id, amount, reason, status, needs_manager_approval, needs_finance_approval, needs_hr_approval)
       VALUES ($1,$2,$3,'pending',$4,$5,$6)
       RETURNING *`,
      [staffUserId, amount, reason, policy.needsManager, policy.needsFinance, policy.needsHr]
    );
    notifyRequestSubmitted('loan', rows[0]);
    res.status(201).json(
      presentStaffRequest(
        {
          ...rows[0],
          full_name: target.full_name,
          role: target.role,
          staff_code: target.staff_code,
          manager_id: target.manager_id,
        },
        req.user,
        'loan'
      )
    );
  } catch (e) {
    next(e);
  }
});

/** What approving a loan does: books the repayment as a deduction next payroll period. */
async function loanApprovalEffects(client, row, staff, actorId) {
    const next = nextPayrollPeriod(cairoParts().date);
    const inserted = await insertDeduction(client, [
      row.staff_user_id,
      row.amount,
      String(row.reason || 'Salary loan').slice(0, 255),
      next.deductionDate,
      'loan',
      actorId,
      null,
      null,
      dailyRate(staff.base_salary),
      null,
    ]);
    return {
      deduct_year: next.year,
      deduct_month: next.month,
      deduction_id: inserted?.id ?? null,
    };
}

router.post('/hr/loans/:id/review', async (req, res, next) => {
  try {
    const updated = await reviewStaffRequest({
      table: 'staff_loan_requests',
      id: req.params.id,
      actor: req.user,
      body: req.body,
      onApprove: (client, row, staff) => loanApprovalEffects(client, row, staff, req.user.id),
    });
    res.json(updated);
  } catch (e) {
    next(e);
  }
});

router.get('/hr/wfh', async (req, res, next) => {
  try {
    if (req.user.role === 'owner') return res.status(403).json({ error: 'Forbidden' });
    res.json(await listStaffRequests(req, 'staff_wfh_requests'));
  } catch (e) {
    next(e);
  }
});

router.post('/hr/wfh', async (req, res, next) => {
  try {
    if (req.user.role === 'admin') {
      return res.status(403).json({ error: 'Admins do not request work-from-home days' });
    }
    if (req.user.role === 'owner') return res.status(403).json({ error: 'Forbidden' });
    const workDate = String(req.body?.work_date || '').slice(0, 10);
    const reason = String(req.body?.reason || '').trim();
    if (!workDate) return res.status(400).json({ error: 'Work date is required' });
    let staffUserId = req.user.id;
    if (isHrActor(req.user) && req.body?.staff_user_id) {
      staffUserId = Number(req.body.staff_user_id);
    }
    const target = await loadStaffForHr(staffUserId);
    assertCanTargetBenefits(target);
    if (!canRequestWfh(target.role)) {
      const error = isFieldOperationsRole(target.role)
        ? 'Operations staff work in the field and do not use office attendance or work-from-home days'
        : target.role === 'web_developer'
          ? 'Web developers work remotely and do not submit work-from-home requests'
          : 'Your role does not use work-from-home requests';
      return res.status(400).json({ error });
    }
    const { rows: existing } = await query(
      `SELECT id FROM staff_wfh_requests
       WHERE staff_user_id = $1 AND work_date = $2::date AND status IN ('pending','approved')
       LIMIT 1`,
      [staffUserId, workDate]
    );
    if (existing[0]) {
      return res.status(400).json({ error: 'A work-from-home request already exists for that day' });
    }
    const policy = wfhRequestPolicy(target.role);
    if (!policy.canRequest) {
      return res.status(403).json({ error: 'This role cannot request work-from-home days' });
    }
    const { rows } = await query(
      `INSERT INTO staff_wfh_requests
         (staff_user_id, work_date, reason, status, needs_manager_approval, needs_hr_approval)
       VALUES ($1,$2::date,$3,'pending',$4,$5)
       RETURNING *`,
      [staffUserId, workDate, reason || null, policy.needsManager, policy.needsHr]
    );
    notifyRequestSubmitted('wfh', rows[0]);
    res.status(201).json(
      presentStaffRequest(
        {
          ...rows[0],
          full_name: target.full_name,
          role: target.role,
          staff_code: target.staff_code,
          manager_id: target.manager_id,
          approval_mode: policy.approvalMode || 'all',
        },
        req.user,
        'wfh'
      )
    );
  } catch (e) {
    next(e);
  }
});

router.post('/hr/wfh/:id/review', async (req, res, next) => {
  try {
    const updated = await reviewStaffRequest({
      table: 'staff_wfh_requests',
      id: req.params.id,
      actor: req.user,
      body: req.body,
      onApprove: (client, row, staff) => wfhApprovalEffects(client, row, staff, req.user.id),
    });
    res.json(updated);
  } catch (e) {
    next(e);
  }
});

/** An approved WFH day is a half-day deduction. Shared with the one-approval catch-up job. */
async function wfhApprovalEffects(client, row, staff, actorId) {
  const computed = computeHalfDayDeduction(staff.base_salary);
  const inserted = await insertDeduction(client, [
    row.staff_user_id,
    computed.amount,
    computed.label,
    row.work_date,
    'wfh',
    actorId,
    null,
    null,
    computed.daily_rate,
    computed.days_factor,
  ]);
  return { deduction_id: inserted?.id ?? null };
}

function autoHolidayAccessDate(createdAt) {
  const d = createdAt instanceof Date ? new Date(createdAt) : new Date(createdAt);
  if (Number.isNaN(d.getTime())) return null;
  d.setMonth(d.getMonth() + 6);
  return d.toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
}

const BALANCE_FIELDS = { casual: 'leave_casual_days', annual: 'leave_annual_days', unpaid: 'leave_unpaid_days' };

/**
 * Everyone's holiday picture in one go: access setting and the date it opens on its own, balances
 * (what's left after pending requests), excuses used this pay month, days taken this year and what's next.
 */
async function holidayAccessRows(staffId = null) {
  const today = cairoParts().date;
  const cycle = payrollCycleForDate(today);
  const yearStart = `${today.slice(0, 4)}-01-01`;
  const params = [];
  let filter = '';
  if (staffId) {
    params.push(staffId);
    filter = `AND u.id = $${params.length}`;
  }
  const { rows } = await query(
    `SELECT id, full_name, role, staff_code, is_active, created_at,
            COALESCE(holiday_access, 'auto') AS holiday_access,
            COALESCE(leave_casual_days, 0)::int AS leave_casual_days,
            COALESCE(leave_annual_days, 0)::int AS leave_annual_days,
            COALESCE(leave_unpaid_days, 0)::int AS leave_unpaid_days
     FROM staff_users u
     WHERE role NOT IN ('owner', 'admin') ${filter}
     ORDER BY full_name`,
    params
  );
  const ids = rows.map((r) => r.id);
  if (!ids.length) return { rows: [], cycle, today };
  const [pending, taken, excuses, upcoming] = await Promise.all([
    query(
      `SELECT staff_user_id, leave_type, COALESCE(SUM(days), 0)::int AS days, COUNT(*)::int AS n
       FROM staff_leave_requests WHERE status = 'pending' AND staff_user_id = ANY($1::int[])
       GROUP BY staff_user_id, leave_type`,
      [ids]
    ),
    query(
      `SELECT staff_user_id, leave_type, COALESCE(SUM(days), 0)::int AS days
       FROM staff_leave_requests
       WHERE status = 'approved' AND start_date >= $2::date AND start_date < ($2::date + interval '1 year') AND staff_user_id = ANY($1::int[])
         AND leave_type IN ('casual', 'annual', 'unpaid', 'sick')
       GROUP BY staff_user_id, leave_type`,
      [ids, yearStart]
    ),
    query(
      `SELECT staff_user_id, COUNT(DISTINCT start_date)::int AS n
       FROM staff_leave_requests
       WHERE leave_type IN ('paid_excuse', 'early_leave') AND status IN ('pending', 'approved')
         AND start_date >= $2::date AND start_date < $3::date AND staff_user_id = ANY($1::int[])
       GROUP BY staff_user_id`,
      [ids, cycle.from, cycle.to]
    ),
    query(
      `SELECT DISTINCT ON (staff_user_id) staff_user_id, leave_type, start_date::text AS start_date, end_date::text AS end_date
       FROM staff_leave_requests
       WHERE status = 'approved' AND end_date >= $2::date AND staff_user_id = ANY($1::int[])
         AND leave_type IN ('casual', 'annual', 'unpaid', 'sick')
       ORDER BY staff_user_id, start_date`,
      [ids, today]
    ),
  ]);
  const key = (r) => `${r.staff_user_id}|${normalizeExcuseLeaveType(r.leave_type)}`;
  const pendingBy = new Map(pending.rows.map((r) => [key(r), r]));
  const takenBy = new Map(taken.rows.map((r) => [key(r), Number(r.days) || 0]));
  const excusesBy = new Map(excuses.rows.map((r) => [r.staff_user_id, Number(r.n) || 0]));
  const grantsBy = await excuseGrantsByStaff(payrollCycleKey(cycle));
  const nextBy = new Map(upcoming.rows.map((r) => [r.staff_user_id, r]));
  const unlimited = isUnpaidLeaveUnlimited();
  const now = new Date();
  return {
    today,
    cycle,
    rows: rows.map((r) => {
      const pend = (t) => Number(pendingBy.get(`${r.id}|${t}`)?.days) || 0;
      const pendingRequests = pending.rows.filter((p) => p.staff_user_id === r.id).reduce((sum, p) => sum + (Number(p.n) || 0), 0);
      const used = excusesBy.get(r.id) || 0;
      return {
        id: r.id,
        full_name: r.full_name,
        role: r.role,
        staff_code: r.staff_code,
        is_active: r.is_active,
        created_at: r.created_at,
        holiday_access: r.holiday_access,
        can_request_holidays: canRequestHolidays(r, now),
        tenure_months: monthsBetween(r.created_at, now),
        // The day paid holidays open on their own (6 months after joining), whatever the current setting.
        auto_access_on: autoHolidayAccessDate(r.created_at),
        balances: {
          casual: { balance: r.leave_casual_days, pending: pend('casual'), available: Math.max(0, r.leave_casual_days - pend('casual')), taken_this_year: takenBy.get(`${r.id}|casual`) || 0 },
          annual: { balance: r.leave_annual_days, pending: pend('annual'), available: Math.max(0, r.leave_annual_days - pend('annual')), taken_this_year: takenBy.get(`${r.id}|annual`) || 0 },
          unpaid: {
            balance: unlimited ? null : r.leave_unpaid_days,
            unlimited,
            pending: pend('unpaid'),
            available: unlimited ? null : Math.max(0, r.leave_unpaid_days - pend('unpaid')),
            taken_this_year: takenBy.get(`${r.id}|unpaid`) || 0,
          },
          sick: { taken_this_year: takenBy.get(`${r.id}|sick`) || 0 },
        },
        excuses: (() => {
          const max = PAID_EXCUSE_MAX_PER_MONTH + (grantsBy.get(Number(r.id)) || 0);
          return { used, max, remaining: Math.max(0, max - used) };
        })(),
        pending_requests: pendingRequests,
        next_leave: nextBy.get(r.id) || null,
      };
    }),
  };
}

/** Is any payroll month touched by these dates already paid? Returns its label, or null. */
async function paidPayrollMonthIn(start, end) {
  const cycles = new Map();
  for (const d of [start, end]) {
    const c = payrollCycleForDate(d);
    cycles.set(`${c.year}-${c.month}`, c);
  }
  for (const c of cycles.values()) {
    const { rows } = await query(
      `SELECT 1 FROM staff_payroll_entries WHERE period_year = $1 AND period_month = $2 AND status = 'paid' LIMIT 1`,
      [c.year, c.month]
    );
    if (rows[0]) return new Date(Date.UTC(c.year, c.month - 1, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  }
  return null;
}

router.get('/hr/emergency-holidays', requireRoles(...HR_ROLES), async (_req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT h.id, h.start_date::text AS start_date, h.end_date::text AS end_date, h.reason, h.applies_to,
              COALESCE(h.roles, '{}') AS roles, COALESCE(h.staff_ids, '{}') AS staff_ids, h.created_at,
              u.full_name AS created_by_name,
              (SELECT array_agg(s.full_name ORDER BY s.full_name) FROM staff_users s WHERE s.id = ANY(h.staff_ids)) AS staff_names
       FROM staff_emergency_holidays h
       LEFT JOIN staff_users u ON u.id = h.created_by
       ORDER BY h.start_date DESC, h.id DESC
       LIMIT 200`
    );
    res.json({ items: rows });
  } catch (e) {
    next(e);
  }
});

router.post('/hr/emergency-holidays', requireRoles(...HR_ROLES), async (req, res, next) => {
  try {
    const { rows: roleRows } = await query(`SELECT DISTINCT role FROM staff_users WHERE role <> 'owner'`);
    const h = cleanEmergencyHoliday(req.body || {}, { knownRoles: roleRows.map((r) => r.role) });
    if (h.applies_to === 'staff') {
      const { rows } = await query(`SELECT id FROM staff_users WHERE id = ANY($1::int[]) AND role <> 'owner'`, [h.staff_ids]);
      if (rows.length !== h.staff_ids.length) return res.status(400).json({ error: 'Some of the chosen people were not found' });
    }
    const paidMonth = await paidPayrollMonthIn(h.start_date, h.end_date);
    if (paidMonth) return res.status(409).json({ error: `The ${paidMonth} payroll is already paid, so its days can't change` });

    const client = await pool.connect();
    let saved;
    let affected = [];
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        `INSERT INTO staff_emergency_holidays (start_date, end_date, reason, applies_to, roles, staff_ids, created_by)
         VALUES ($1::date, $2::date, $3, $4, $5::text[], $6::int[], $7)
         RETURNING id, start_date::text AS start_date, end_date::text AS end_date, reason, applies_to, roles, staff_ids`,
        [h.start_date, h.end_date, h.reason, h.applies_to, h.roles, h.staff_ids, req.user.id]
      );
      saved = rows[0];
      const { rows: staffRows } = await client.query(`SELECT id, role FROM staff_users WHERE role <> 'owner'`);
      affected = staffRows.filter((s) => coversStaff(saved, s)).map((s) => s.id);
      if (affected.length) {
        // Paid days off: remove the lateness/no-show penalties already on those days, and zero them in attendance.
        await client.query(
          `DELETE FROM staff_salary_deductions
           WHERE staff_user_id = ANY($1::int[]) AND deduction_date BETWEEN $2::date AND $3::date
             AND category IN ('lateness', 'absence')`,
          [affected, h.start_date, h.end_date]
        );
        await client.query(
          `UPDATE staff_attendance SET deduction_amount = 0, updated_at = now()
           WHERE staff_user_id = ANY($1::int[]) AND work_date BETWEEN $2::date AND $3::date
             AND status IN ('late', 'no_show') AND COALESCE(deduction_amount, 0) <> 0`,
          [affected, h.start_date, h.end_date]
        );
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
    // Hours-per-week staff owe less for those days: re-check their recent weeks.
    settleWeeklyHours({ query }).catch((err) => console.warn('[hr] weekly hours re-check failed:', err.message));
    res.status(201).json({ holiday: saved, affected_staff: affected.length });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    next(e);
  }
});

router.delete('/hr/emergency-holidays/:id', requireRoles(...HR_ROLES), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const { rows } = await query(`SELECT start_date::text AS start_date, end_date::text AS end_date FROM staff_emergency_holidays WHERE id = $1`, [id]);
    if (!rows[0]) return res.status(404).json({ error: 'Emergency holiday not found' });
    const paidMonth = await paidPayrollMonthIn(rows[0].start_date, rows[0].end_date);
    if (paidMonth) return res.status(409).json({ error: `The ${paidMonth} payroll is already paid, so its days can't change` });
    await query(`DELETE FROM staff_emergency_holidays WHERE id = $1`, [id]);
    settleWeeklyHours({ query }).catch((err) => console.warn('[hr] weekly hours re-check failed:', err.message));
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

router.get('/hr/holiday-access', requireRoles(...HR_ROLES), async (_req, res, next) => {
  try {
    const { rows, cycle, today } = await holidayAccessRows();
    // ?full=1 also returns today and the current pay month (for the excuse count); without it, the plain list.
    if (_req.query.full === '1') return res.json({ today, cycle: { from: cycle.from, through: cycle.through }, rows });
    res.json(rows);
  } catch (e) {
    next(e);
  }
});

function parseBalanceChanges(body) {
  const changes = {};
  for (const [name, col] of Object.entries(BALANCE_FIELDS)) {
    if (body?.[name] === undefined || body?.[name] === null || body?.[name] === '') continue;
    const n = Number(body[name]);
    if (!Number.isInteger(n) || n < 0 || n > 365) {
      throw Object.assign(new Error(`The ${name} balance must be a whole number of days (0–365)`), { status: 400 });
    }
    changes[col] = n;
  }
  if (!Object.keys(changes).length) throw Object.assign(new Error('Nothing to change'), { status: 400 });
  return changes;
}

/** Set one person's casual / annual / unpaid balances (whole days). */
router.patch('/hr/holiday-access/:id/balances', requireRoles(...HR_ROLES), async (req, res, next) => {
  try {
    const staff = await loadStaffForHr(Number(req.params.id));
    assertCanEditStaffCompensation(req.user, staff.id, 'holiday balances');
    const changes = parseBalanceChanges(req.body);
    const cols = Object.keys(changes);
    const before = Object.fromEntries(cols.map((c) => [c, Number(staff[c]) || 0]));
    await query(
      `UPDATE staff_users SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')}, updated_at = now() WHERE id = $1`,
      [staff.id, ...cols.map((c) => changes[c])]
    );
    await logAudit({
      userId: req.user.id,
      action: 'LEAVE_BALANCE_UPDATE',
      entityType: 'staff_user',
      entityId: staff.id,
      details: { name: staff.full_name, before, after: changes, note: String(req.body?.note || '').slice(0, 300) || undefined },
    });
    const { rows } = await holidayAccessRows(staff.id);
    res.json(rows[0]);
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    next(e);
  }
});

/**
 * Change many people's balances at once: set to a number, or add / take away days
 * (e.g. "+1 annual day for everyone this month"). Balances never go below 0.
 */
router.post('/hr/holiday-access/balances/bulk', requireRoles(...HR_ROLES), async (req, res, next) => {
  try {
    const field = BALANCE_FIELDS[String(req.body?.type || '')];
    if (!field) return res.status(400).json({ error: 'Choose casual, annual or unpaid' });
    const mode = ['set', 'add', 'subtract'].includes(req.body?.mode) ? req.body.mode : null;
    if (!mode) return res.status(400).json({ error: 'Choose set, add or take away' });
    const value = Number(req.body?.days);
    if (!Number.isInteger(value) || value < 0 || value > 365) return res.status(400).json({ error: 'Days must be a whole number (0–365)' });
    const ids = [...new Set((req.body?.staff_ids || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    if (!ids.length) return res.status(400).json({ error: 'Choose at least one person' });
    if (ids.some((id) => !canEditStaffCompensation(req.user, id))) {
      return res.status(403).json({ error: 'Only HR, an HR Manager, or a CEO can change holiday balances' });
    }
    const expr = mode === 'set' ? '$2' : mode === 'add' ? `COALESCE(${field}, 0) + $2` : `GREATEST(0, COALESCE(${field}, 0) - $2)`;
    const { rows } = await query(
      `UPDATE staff_users SET ${field} = LEAST(365, ${expr}), updated_at = now()
       WHERE id = ANY($1::int[]) AND role NOT IN ('owner', 'admin')
       RETURNING id, full_name, ${field} AS days`,
      [ids, value]
    );
    await logAudit({
      userId: req.user.id,
      action: 'LEAVE_BALANCE_BULK_UPDATE',
      entityType: 'staff_user',
      entityId: null,
      details: { name: `${rows.length} staff`, type: req.body.type, mode, days: value, staff: rows.map((r) => r.full_name), note: String(req.body?.note || '').slice(0, 300) || undefined },
    });
    res.json({ updated: rows.length });
  } catch (e) {
    next(e);
  }
});

router.patch('/hr/holiday-access/:id', requireRoles(...HR_ROLES), async (req, res, next) => {
  try {
    const access = String(req.body?.holiday_access || '').toLowerCase();
    if (!['auto', 'granted', 'denied'].includes(access)) {
      return res.status(400).json({ error: 'holiday_access must be auto, granted, or denied' });
    }
    const staff = await loadStaffForHr(Number(req.params.id));
    assertCanEditStaffCompensation(req.user, staff.id, 'holiday access');
    const { rows } = await query(
      `UPDATE staff_users SET holiday_access = $1, updated_at = now() WHERE id = $2
       RETURNING id, full_name, role, staff_code, created_at,
                 COALESCE(holiday_access, 'auto') AS holiday_access`,
      [access, staff.id]
    );
    const { rows: full } = await holidayAccessRows(rows[0].id);
    res.json(full[0]);
  } catch (e) {
    next(e);
  }
});

function assertAttendanceExcelFile(file) {
  const name = String(file?.originalname || file?.name || '').trim();
  if (!/\.xlsx?$/i.test(name)) {
    const err = new Error('Upload an Excel Original Records Report (.xls or .xlsx) only');
    err.status = 400;
    throw err;
  }
}

function loadAttendanceJson(file) {
  assertAttendanceExcelFile(file);
  const buf = file.buffer;
  const head = buf.slice(0, 800).toString('utf8');
  // Some door systems export HTML tables saved as .xls — still require the Original Records columns.
  if (/<html/i.test(head) || /<table/i.test(head)) {
    return parseHtmlExcelTables(buf.toString('utf8'));
  }
  try {
    return readFirstSheetRows(buf);
  } catch (err) {
    if (err.status) throw err;
    const asText = buf.toString('utf8');
    if (/<td/i.test(asText)) return parseHtmlExcelTables(asText);
    const wrapped = new Error('Could not read the Excel file. Use the Original Records Report .xls/.xlsx template');
    wrapped.status = 400;
    throw wrapped;
  }
}

router.get('/hr/attendance', requireRoles(...HR_ROLES), async (req, res, next) => {
  try {
    const { year, month, from, to } = parsePeriod(req);
    const days = [];
    const cursor = new Date(`${from}T00:00:00`);
    const end = new Date(`${to}T00:00:00`);
    while (cursor < end) {
      const y = cursor.getFullYear();
      const m = String(cursor.getMonth() + 1).padStart(2, '0');
      const d = String(cursor.getDate()).padStart(2, '0');
      days.push(`${y}-${m}-${d}`);
      cursor.setDate(cursor.getDate() + 1);
    }

    const { rows: staffRows } = await query(
      `SELECT id, full_name, role, staff_code, is_active,
              COALESCE(base_salary, 0)::float AS base_salary,
              COALESCE(office_attendance_exempt, false) AS office_attendance_exempt,
              COALESCE(days_off, '{}') AS days_off,
              pay_basis, weekly_hours::float AS weekly_hours, weekly_hours_since::text AS weekly_hours_since
       FROM staff_users
       WHERE COALESCE(is_active, 1)::int = 1
       ORDER BY full_name ASC, id ASC`
    );
    const staff = staffRows.filter((s) => hasOfficeAttendance(s.role, s));

    const { rows: attendanceRows } = await query(
      `SELECT staff_user_id, work_date::text AS work_date, status, check_in, check_out,
              deduction_amount, notified, notes
       FROM staff_attendance
       WHERE work_date >= $1::date AND work_date < $2::date`,
      [from, to]
    );
    const { rows: deductionRows } = await query(
      `SELECT staff_user_id, deduction_date::text AS deduction_date, category, amount,
              arrival_time, notified, reason
       FROM staff_salary_deductions
       WHERE category IN ('lateness', 'absence')
         AND deduction_date >= $1::date AND deduction_date < $2::date
       ORDER BY id`,
      [from, to]
    );
    const { rows: leaveRows } = await query(
      `SELECT id, staff_user_id, leave_type,
              start_date::text AS start_date, end_date::text AS end_date,
              start_time::text AS start_time, end_time::text AS end_time
       FROM staff_leave_requests
       WHERE status = 'approved'
         AND start_date < $2::date
         AND end_date >= $1::date`,
      [from, to]
    );
    const { rows: excuseRows } = await query(
      `SELECT staff_user_id, COUNT(DISTINCT start_date)::int AS used
       FROM staff_leave_requests
       WHERE status IN ('pending', 'approved')
         AND leave_type IN ('paid_excuse', 'early_leave')
         AND start_date >= $1::date
         AND start_date < $2::date
       GROUP BY staff_user_id`,
      [from, to]
    );
    const excuseUsedByStaff = new Map(excuseRows.map((row) => [row.staff_user_id, Number(row.used) || 0]));
    const excuseGrants = await excuseGrantsByStaff(`${year}-${String(month).padStart(2, '0')}`);

    const cells = {};
    for (const row of deductionRows) {
      cells[cellKey(row.staff_user_id, row.deduction_date)] = cellFromDeduction(row);
    }
    for (const row of attendanceRows) {
      cells[cellKey(row.staff_user_id, row.work_date)] = mapAttendanceRow(row);
    }
    const salaryByStaff = Object.fromEntries(staff.map((s) => [s.id, Number(s.base_salary) || 0]));
    for (const leave of leaveRows) {
      const fullDayExcuse =
        normalizeExcuseLeaveType(leave.leave_type) === 'paid_excuse' &&
        !leave.start_time &&
        !leave.end_time;
      if (leaveDoesNotAffectAttendance(leave.leave_type) && !fullDayExcuse) continue;
      for (const date of days) {
        if (!dateCoveredByRanges(date, [leave])) continue;
        const baseSalary = salaryByStaff[leave.staff_user_id] || 0;
        cells[cellKey(leave.staff_user_id, date)] = {
          staff_user_id: leave.staff_user_id,
          work_date: date,
          status: 'holiday',
          leave_type: leave.leave_type,
          leave_request_id: leave.id,
          start_date: leave.start_date,
          end_date: leave.end_date,
          check_in: null,
          check_out: null,
          deduction_amount: leaveDayDeductionAmount(leave.leave_type, baseSalary),
          notified: false,
          notes: '',
        };
      }
    }
    const { rows: wfhRows } = await query(
      `SELECT w.staff_user_id, w.work_date::text AS work_date,
              COALESCE(d.amount, 0)::float AS deduction_amount
       FROM staff_wfh_requests w
       LEFT JOIN staff_salary_deductions d ON d.id = w.deduction_id
       WHERE w.status = 'approved'
         AND w.work_date >= $1::date
         AND w.work_date < $2::date`,
      [from, to]
    );
    for (const wfh of wfhRows) {
      const key = cellKey(wfh.staff_user_id, wfh.work_date);
      const existing = cells[key];
      if (existing && existing.status !== 'no_show' && existing.status !== 'wfh') continue;
      cells[key] = {
        staff_user_id: wfh.staff_user_id,
        work_date: wfh.work_date,
        status: 'wfh',
        leave_type: 'wfh',
        check_in: null,
        check_out: null,
        deduction_amount: Number(wfh.deduction_amount) || existing?.deduction_amount || 0,
        notified: false,
        notes: 'Work from home',
      };
    }

    for (const person of staff) {
      for (const date of days) {
        const key = cellKey(person.id, date);
        if (cells[key]) continue;
        if (!isScheduledDayOff(person.days_off, date)) continue;
        cells[key] = {
          staff_user_id: person.id,
          work_date: date,
          status: 'day_off',
          scheduled: true,
          check_in: null,
          check_out: null,
          deduction_amount: 0,
          notified: false,
          notes: '',
        };
      }
    }

    // Emergency paid holidays: an empty or no-show day becomes a paid holiday; a day someone still worked
    // keeps its record (at no cost) and is marked.
    const lastDay = days[days.length - 1] || from;
    const emergencies = await listEmergencyHolidays(query, from, lastDay);
    for (const person of staff) {
      for (const date of days) {
        const h = holidayFor(emergencies, person, date);
        if (!h) continue;
        const key = cellKey(person.id, date);
        const existing = cells[key];
        if (existing && existing.status === 'day_off') continue;
        if (existing && existing.status !== 'no_show') {
          cells[key] = { ...existing, emergency: h.reason, deduction_amount: existing.status === 'holiday' || existing.status === 'wfh' ? existing.deduction_amount : 0 };
          continue;
        }
        cells[key] = {
          staff_user_id: person.id,
          work_date: date,
          status: 'holiday',
          leave_type: 'emergency',
          emergency: h.reason,
          check_in: null,
          check_out: null,
          deduction_amount: 0,
          notified: false,
          notes: h.reason,
        };
      }
    }

    // Paid by hours: minutes worked per day (the attendance box when it has both times, else the clock-in).
    const worked = {};
    const hourly = staff.filter((s) => isWeeklyHoursStaff(s));
    if (hourly.length) {
      const { rows: clockRows } = await query(
        `SELECT staff_user_id, work_date::text AS work_date, kind, at FROM staff_clock_events
         WHERE staff_user_id = ANY($1::int[]) AND work_date >= $2::date AND work_date < $3::date
         ORDER BY at, id`,
        [hourly.map((s) => s.id), from, to]
      );
      const now = new Date();
      for (const person of hourly) {
        const perDay = workedMinutesByDay(
          clockRows.filter((e) => e.staff_user_id === person.id),
          attendanceRows.filter((r) => r.staff_user_id === person.id),
          now
        );
        for (const [date, v] of perDay) worked[cellKey(person.id, date)] = v;
        // Hours for the week done: the working days left in that week are days off.
        const hoursDone = await hoursMetDaysOffInRange(query, person, from, lastDay, { now }).catch(() => new Set());
        for (const date of hoursDone) {
          const key = cellKey(person.id, date);
          if (cells[key] && cells[key].status !== 'no_show') continue;
          cells[key] = {
            staff_user_id: person.id,
            work_date: date,
            status: 'day_off',
            hours_done: true,
            check_in: null,
            check_out: null,
            deduction_amount: 0,
            notified: false,
            notes: 'Weekly hours done',
          };
        }
      }
    }

    res.json({
      year,
      month,
      from_date: from,
      to_date: to,
      days,
      staff: staff.map((s) => ({
        ...s,
        daily_rate: dailyRate(s.base_salary),
        paid_excuse_used: excuseUsedByStaff.get(s.id) || 0,
        paid_excuse_max: PAID_EXCUSE_MAX_PER_MONTH + (excuseGrants.get(Number(s.id)) || 0),
        paid_by_hours: isWeeklyHoursStaff(s),
      })),
      cells,
      worked,
      emergency_holidays: emergencies,
    });
  } catch (e) {
    next(e);
  }
});

router.put('/hr/attendance', requireRoles(...HR_ROLES), async (req, res, next) => {
  try {
    const b = req.body || {};
    const staffUserId = Number(b.staff_user_id);
    const date = String(b.work_date || b.date || '').slice(0, 10);
    if (!staffUserId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({ error: 'Staff and date are required' });
    }
    const staff = await loadStaffForHr(staffUserId);
    if (!hasOfficeAttendance(staff.role, staff)) {
      return res.status(400).json({ error: 'This role does not use office attendance' });
    }

    if (b.clear === true || b.status === '' || b.status === 'clear') {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await removeSingleDayLeavesForDate(client, staff, date);
        await client.query(
          `DELETE FROM staff_salary_deductions
           WHERE staff_user_id = $1
             AND deduction_date = $2::date
             AND category IN ('lateness', 'absence')`,
          [staff.id, date]
        );
        await client.query(
          `DELETE FROM staff_attendance WHERE staff_user_id = $1 AND work_date = $2::date`,
          [staff.id, date]
        );
        await clearWfhForDate(client, staff.id, date);
        await client.query('COMMIT');
      } catch (err) {
        try {
          await client.query('ROLLBACK');
        } catch (_) {}
        throw err;
      } finally {
        client.release();
      }
      return res.json({ ok: true, cleared: true, staff_user_id: staff.id, work_date: date });
    }

    const status = String(b.status || '').trim();
    if (status === 'holiday') {
      if (String(b.leave_type || '').trim().toLowerCase() === 'wfh') {
        const cell = await setAttendanceWfhDay({
          staff,
          date,
          actorId: req.user.id,
        });
        return res.json({ ok: true, cell });
      }
      const requested = normalizeExcuseLeaveType(String(b.leave_type || '').trim());
      if (requested === 'paid_excuse' || String(b.leave_type || '').trim().toLowerCase() === 'excuse') {
        const marked = await markAttendanceExcuse({
          staff,
          date,
          checkIn: b.check_in,
          actorId: req.user.id,
        });
        return res.json({ ok: true, cell: marked.cell, counted_as_late: marked.counted_as_late });
      }
      const cell = await setAttendanceHolidayDay({
        staff,
        date,
        leaveType: b.leave_type,
        actorId: req.user.id,
      });
      return res.json({ ok: true, cell });
    }

    // Switching to an attendance status removes a single-day holiday or work-from-home mark.
    const covering = await loadCoveringAttendanceLeaves(staff.id, date);
    const switchClient = await pool.connect();
    try {
      await switchClient.query('BEGIN');
      if (covering.length) await removeSingleDayLeavesForDate(switchClient, staff, date);
      await clearWfhForDate(switchClient, staff.id, date);
      await switchClient.query('COMMIT');
    } catch (err) {
      try {
        await switchClient.query('ROLLBACK');
      } catch (_) {}
      throw err;
    } finally {
      switchClient.release();
    }

    const amountRaw = b.deduction_amount;
    const amount =
      amountRaw === '' || amountRaw == null || amountRaw === undefined
        ? null
        : Number(amountRaw);
    const cell = await upsertAttendanceRecord({
      staff,
      date,
      status,
      checkIn: b.check_in,
      checkOut: b.check_out,
      amount,
      notified: b.notified,
      actorId: req.user.id,
    });
    res.json({ ok: true, cell });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    next(e);
  }
});

router.post(
  '/hr/attendance/import',
  requireRoles(...HR_ROLES),
  (req, res, next) => {
    excelUpload.single('file')(req, res, (err) => {
      if (!err) return next();
      const message =
        err.code === 'LIMIT_FILE_SIZE'
          ? 'Excel file is too large (max 20 MB)'
          : err.message || 'Upload an Excel Original Records Report (.xls or .xlsx) only';
      return res.status(400).json({ error: message });
    });
  },
  async (req, res, next) => {
    try {
      if (!req.file?.buffer) {
        return res.status(400).json({ error: 'Upload an Excel Original Records Report (.xls or .xlsx)' });
      }
      let json;
      try {
        json = loadAttendanceJson(req.file);
        assertOriginalRecordsAttendanceTemplate(json);
      } catch (err) {
        return res.status(err.status || 400).json({ error: err.message });
      }
      const punches = parseAttendanceRows(json).filter((r) => r.staff_code || r.name || r.date);
      if (!punches.length) {
        return res.status(400).json({
          error: 'The sheet has no attendance rows. Use Person ID, Time, and Attendance Status',
        });
      }
      if (!isDoorPunchLog(punches)) {
        return res.status(400).json({
          error:
            'Wrong template. Attendance Status must include Check-in / Check-out (Original Records Report)',
        });
      }
      let parsed = collapsePunchAttendance(punches);
      if (!parsed.length) {
        return res.status(400).json({
          error: 'Could not read punch times. Check the Time column uses dates like 8/30/2026 11:06',
        });
      }

      const { rows: staffRows } = await query(
        `SELECT id, staff_code, legacy_staff_code, full_name, base_salary, role,
                COALESCE(office_attendance_exempt, false) AS office_attendance_exempt,
                COALESCE(days_off, '{}') AS days_off,
                shift_start::text AS shift_start, shift_end::text AS shift_end, pay_basis,
                weekly_hours::float AS weekly_hours
         FROM staff_users WHERE role NOT IN ('owner', 'admin')`
      );

      parsed = parsed.concat(fillMissingOfficeAbsences(parsed, staffRows));

      const dates = parsed.map((p) => p.date).filter(Boolean).sort();
      const minDate = dates[0] || cairoParts().date;
      const maxDate = dates[dates.length - 1] || minDate;

      const { rows: leaveRows } = await query(
        `SELECT staff_user_id, leave_type,
                start_date::text AS start_date, end_date::text AS end_date,
                start_time::text AS start_time, end_time::text AS end_time
         FROM staff_leave_requests
         WHERE status = 'approved' AND start_date <= $2::date AND end_date >= $1::date`,
        [minDate, maxDate]
      );
      // Full-day leave, and full-day excuses / missions, mean the person is not expected at the office.
      // Timed excuses / missions only cover part of the day (see coveredLateArrival below).
      const leavesByStaff = new Map();
      const timedExcusesByStaff = new Map();
      for (const l of leaveRows) {
        const timed = Boolean(l.start_time && l.end_time);
        if (leaveDoesNotAffectAttendance(l.leave_type) && timed) {
          const list = timedExcusesByStaff.get(l.staff_user_id) || [];
          list.push(l);
          timedExcusesByStaff.set(l.staff_user_id, list);
          continue;
        }
        const list = leavesByStaff.get(l.staff_user_id) || [];
        list.push(l);
        leavesByStaff.set(l.staff_user_id, list);
      }
      // An approved excuse or mission that starts at the beginning of the person's shift covers a late
      // arrival up to its end time — the same rule as the phone clock-in.
      const coveredLateArrival = (staff, date, arrival) =>
        (timedExcusesByStaff.get(staff.id) || []).some(
          (l) => l.start_date <= date && l.end_date >= date
            && String(l.start_time).slice(0, 5) <= minutesToHhMm(shiftOf(staff).start + 15)
            && String(l.end_time).slice(0, 5) >= String(arrival).slice(0, 5)
        );

      const { rows: wfhRows } = await query(
        `SELECT staff_user_id, work_date::text AS work_date
         FROM staff_wfh_requests
         WHERE status = 'approved' AND work_date >= $1::date AND work_date <= $2::date`,
        [minDate, maxDate]
      );
      const wfhByStaff = new Map();
      for (const w of wfhRows) {
        const set = wfhByStaff.get(w.staff_user_id) || new Set();
        set.add(w.work_date);
        wfhByStaff.set(w.staff_user_id, set);
      }

      const staffById = new Map(staffRows.map((s) => [String(s.id), s]));
      const staffByCode = new Map();
      for (const s of staffRows) {
        const code = normalizePersonId(s.staff_code).toLowerCase();
        if (code && !staffByCode.has(code)) staffByCode.set(code, s);
      }
      const findStaff = (row) => {
        const code = normalizePersonId(row.staff_code);
        // Door Person ID = Staff ID (staff_code). Prefer that over internal user id; "90" finds SH-0090.
        if (code && staffByCode.has(code.toLowerCase())) return staffByCode.get(code.toLowerCase());
        if (code) {
          const byId = matchAttendanceStaff(row, staffRows);
          if (byId && normalizePersonId(row.staff_code)) return byId;
        }
        if (code && /^\d+$/.test(code) && staffById.has(code)) return staffById.get(code);
        return matchAttendanceStaff(row, staffRows);
      };

      const created = [];
      const skipped = [];
      const errors = [];
      const writesByKey = new Map();
      const importDates = parsed.map((r) => r.date).filter(Boolean).sort();
      const emergencies = importDates.length
        ? await listEmergencyHolidays(query, importDates[0], importDates[importDates.length - 1])
        : [];

      for (const row of parsed) {
        if (!row.date) {
          errors.push({ row: row.row, error: 'Missing date' });
          continue;
        }
        const staff = findStaff(row);
        if (!staff) {
          errors.push({
            row: row.row,
            error: `Unknown staff (${row.staff_code || row.name || 'blank'})`,
          });
          continue;
        }
        if (!hasOfficeAttendance(staff.role, staff)) {
          skipped.push({ row: row.row, staff_user_id: staff.id, reason: 'no_office_attendance' });
          continue;
        }
        // Paid by hours per week: their hours come from the phone clock-in, not the door report.
        if (isWeeklyHoursStaff(staff)) {
          skipped.push({ row: row.row, staff_user_id: staff.id, reason: 'weekly_hours' });
          continue;
        }
        if (isScheduledDayOff(staff.days_off, row.date)) {
          skipped.push({ row: row.row, staff_user_id: staff.id, reason: 'day_off' });
          continue;
        }
        if (dateCoveredByRanges(row.date, leavesByStaff.get(staff.id) || [])) {
          skipped.push({ row: row.row, staff_user_id: staff.id, reason: 'approved_holiday' });
          continue;
        }
        if ((wfhByStaff.get(staff.id) || new Set()).has(row.date)) {
          skipped.push({ row: row.row, staff_user_id: staff.id, reason: 'approved_wfh' });
          continue;
        }
        if (holidayFor(emergencies, staff, row.date)) {
          skipped.push({ row: row.row, staff_user_id: staff.id, reason: 'emergency_holiday' });
          continue;
        }

        try {
          const absent = row.absent || !row.arrival_time;
          const shift = shiftOf(staff);
          let computed = absent
            ? null
            : computeLatenessDeduction(staff.base_salary, row.arrival_time, shift.start);
          if (computed && computed.factor > 0 && coveredLateArrival(staff, row.date, row.arrival_time)) {
            computed = { ...computed, factor: 0, amount: 0 };
          }
          const write = buildAttendanceWrite({
            staff,
            date: row.date,
            status: absent ? 'no_show' : computed.factor <= 0 ? 'on_time' : 'late',
            checkIn: absent ? null : row.arrival_time,
            checkOut: absent ? null : row.check_out_defaulted ? shift.endText : row.check_out,
            amount: absent ? null : computed.amount,
            notified: row.notified,
            actorId: req.user.id,
          });
          writesByKey.set(`${staff.id}|${row.date}`, write);
          if (!absent && computed.factor <= 0) {
            skipped.push({ row: row.row, staff_user_id: staff.id, reason: 'on_time' });
          }
        } catch (err) {
          errors.push({ row: row.row, error: err.message || 'Could not import row' });
        }
      }

      const writes = [...writesByKey.values()];
      if (writes.length) await bulkWriteAttendance(writes);
      created.push(...writes.map((w) => w.cell));

      res.json({
        ok: true,
        created: created.length,
        skipped: skipped.length,
        errors,
        skipped_details: skipped,
        deductions: created,
      });
    } catch (e) {
      next(e);
    }
  }
);

// Shared with the phone clock-in routes (routes/pms/clock.js).
router.attendanceHelpers = { upsertAttendanceRecord, loadStaffForHr };
// Shared with the one-approval catch-up job (jobs/oneApprovalCatchUp.js).
router.requestApprovalHelpers = { leaveApprovalEffects, loanApprovalEffects, wfhApprovalEffects };

module.exports = router;
