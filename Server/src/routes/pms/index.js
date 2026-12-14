const express = require('express');
const bcrypt = require('bcryptjs');
const { query, pool } = require('../../config/db');
const { authStaff, requireRoles, requirePasswordChanged } = require('../../middleware/auth');
const {
  upload,
  attachCloudinaryUrls,
  setCloudinaryFolder,
  FOLDER_UNITS,
  FOLDER_PAYMENTS,
  FOLDER_ID_DOCS,
} = require('../../config/cloudinary');
const compat = require('./compat');
const housekeepingOps = require('./housekeepingOps');
const ownerPortal = require('./ownerPortal');
const roadmapScaffold = require('./roadmapScaffold');
const {
  generateTempPassword,
  normalizeStaffCode,
  assertStaffCodeAvailable,
  generateUniqueStaffCode,
  hasStaffId,
  staffCodeDigits,
  ROLE_PREFIX,
  passwordPolicyOk,
  passwordPolicyMessage,
} = require('../../lib/staffIdentity');
const { bumpStaffAuthSessions } = require('../../lib/staffAuthSessions');
const { parseHireDate } = require('../../lib/hireDate');
const { instapayProofMissing } = require('../../lib/paymentProof');

const { resolveDriveFolderPhotos } = require('../../services/drivePhotos');
const { bookingReference } = require('../../services/bookingEmailHtml');
const { resolveListingStatus } = require('../../lib/unitCompleteness');
const {
  syncUnitListingStatus,
} = require('../../lib/unitListingStatus');
const { FINANCIAL_EPOCH, clampFromDate } = require('../../lib/financialEpoch');
const { setOwnerUnits } = require('../../lib/ownerUnits');
const {
  reservationScopeClause,
  bookingAssigneeClause,
  loadReservationAccess,
  assertReservationOwned,
  assertAssignableSalesPerson,
  isReservationsAgent,
  isAdmin,
} = require('../../lib/reservationScope');
const { lookupProjectMinNights } = require('../../lib/minStay');
const { beachAccessPersistValues, enrichUnitsWithBeachPolicy, withBeachPolicy, computeBeachAccessFee } = require('../../lib/beachAccess');
const { normalizeProjectName } = require('../../lib/projectNames');
const { guestsFromBedrooms } = require('../../lib/guestCapacity');
const { logAudit, diffChanges } = require('../../lib/audit');
const {
  isPartnerFeedUnit,
  queuePartnerInventoryNotify,
} = require('../../services/partnerWebhooks');
const { calcReservationFinancials, reservationUtilitiesAmount } = require('../../lib/commission');
const { normalizeBookingSource } = require('../../lib/bookingSources');
const { channelRevenueSummary } = require('../../lib/channelManager');
const {
  isHrTeamRole,
  assertCanEditStaffCompensation,
  appliesSalaryImmediately,
  normalizeDaysOff,
  parseHhMm,
  cairoParts,
} = require('../../lib/hrRules');
const {
  attachManagerIds,
  resolveStaffManagers,
  syncStaffManagers,
  loadManagerIds,
  supportsMultipleManagers,
  parseSingleManagerId,
} = require('../../lib/staffManagers');
const {
  detachStaffUserReferences,
  asStaffDeleteError,
} = require('../../lib/staffUserCleanup');
const { isUnitAcquisitionRole, UNIT_ACQUISITION_ROLES } = require('../../lib/unitAcquisition');
const {
  LONG_TERM,
  normalizeListingType,
  isLongTermUnit,
  canManageLongTermUnits,
  canReserveLongTermUnits,
} = require('../../lib/listingType');
const { STAFF_EDITOR_ROLES } = require('../../lib/staffEditorRoles');
const UNIT_EDITOR_ROLES = STAFF_EDITOR_ROLES;
const RESERVATION_EDITOR_ROLES = STAFF_EDITOR_ROLES;
const LONG_TERM_UNIT_FORBIDDEN = 'Your role cannot add or edit long-term units';
const LONG_TERM_RESERVATION_FORBIDDEN = 'Your role cannot add or edit long-term reservations';

async function guardLongTermUnit(req, res, next) {
  if (canManageLongTermUnits(req.user)) return next();
  try {
    const { rows } = await query(`SELECT listing_type FROM units WHERE id = $1`, [req.params.id]);
    if (rows[0] && isLongTermUnit(rows[0])) {
      return res.status(403).json({ error: LONG_TERM_UNIT_FORBIDDEN });
    }
    next();
  } catch (e) {
    next(e);
  }
}

async function blocksLongTermReservation(user, unitIds) {
  if (canReserveLongTermUnits(user)) return false;
  const ids = unitIds.filter((id) => id != null && id !== '').map(String);
  if (!ids.length) return false;
  const { rows } = await query(
    `SELECT 1 FROM units WHERE id::text = ANY($1::text[]) AND listing_type = $2 LIMIT 1`,
    [ids, LONG_TERM]
  );
  return !!rows[0];
}

const HR_ROUTE_ROLES = ['admin', 'hr', 'hr_supervisor'];
const USER_ACCOUNT_ROLES = ['hr', 'hr_supervisor', 'unit_acquisition_manager'];
const { normalizePropertyType } = require('../../lib/propertyType');
const {
  PETTY_CASH_ROLES,
  normalizePettyCashScope,
  pettyCashLocationsFor,
  canUsePettyCashLocation,
} = require('../../lib/pettyCashAccess');
const { assertPettyUnitLocation } = require('../../lib/opsPettyCash');
const { refreshBooksReset, afterReset } = require('../../lib/finance/booksReset');

const router = express.Router();
router.use(authStaff);
router.use(requirePasswordChanged);
router.use(require('../../lib/pageAccess').pageAccessGuard);
router.use(require('./pushTokens'));
router.use(compat);
router.use(require('./reportsAnalytics'));
router.use(require('./reservationReceipt'));
router.use(require('./kpi'));
router.use(require('./kpiScorecards'));
router.use(require('./auditLog'));
router.use(require('./financialSystem'));
router.use(require('./financeLedger'));
router.use(require('./financeWorkspace'));
router.use(require('./pettyCashAccounts'));
router.use(housekeepingOps);
router.use(require('./opsCheckins'));
router.use(require('./opsTeam'));
router.use(require('./unitInspections'));
router.use(require('./ownerComments'));
router.use(ownerPortal);
router.use(roadmapScaffold);
router.use(require('./promoCodesAdmin'));
router.use(require('./offersAdmin'));
router.use(require('./sitePopupAdmin'));
router.use(require('./siteSettingsAdmin'));
router.use(require('./hr'));
router.use(require('./hrRulesAdmin'));
router.use(require('./clock'));
router.use(require('./chatbot'));
router.use(require('./inbox'));
router.use(require('./soully'));

function sendList(res, rows) {
  res.json(rows);
}

function slugify(s) {
  return String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 80);
}

function parseOtherDetails(otherDetails) {
  if (!otherDetails) return {};
  try {
    const parsed = typeof otherDetails === 'string' ? JSON.parse(otherDetails) : otherDetails;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function parseFacilities(otherDetails) {
  const parsed = parseOtherDetails(otherDetails);
  return Array.isArray(parsed.facilities) ? parsed.facilities : [];
}

function buildOtherDetails({ facilities, photos_folder_url, cover_drive_url, existing } = {}) {
  const base = parseOtherDetails(existing);
  if (facilities != null) base.facilities = Array.isArray(facilities) ? facilities : [];
  if (photos_folder_url !== undefined) {
    if (photos_folder_url) base.photos_folder_url = String(photos_folder_url).trim();
    else delete base.photos_folder_url;
  }
  if (cover_drive_url !== undefined) {
    if (cover_drive_url) base.cover_drive_url = String(cover_drive_url).trim();
    else delete base.cover_drive_url;
  }
  return JSON.stringify(base);
}

function setListingUnpublishedFlag(existing, unpublished) {
  const base = parseOtherDetails(existing);
  if (unpublished) base.listing_unpublished = true;
  else delete base.listing_unpublished;
  return JSON.stringify(base);
}

function normalizeTagList(value) {
  if (Array.isArray(value)) return value.map((s) => String(s).trim()).filter(Boolean);
  if (value == null || value === '') return [];
  return String(value)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}


function toNum(value, { int = false, fallback = null } = {}) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return int ? Math.round(n) : n;
}

function toText(value, fallback = null) {
  if (value === undefined || value === null) return fallback;
  const s = String(value).trim();
  return s || fallback;
}


function normalizeUnitNumber(value, fallback = null) {
  const text = toText(value, fallback);
  return text ? text.toUpperCase() : fallback;
}

function mapUnitRow(u) {
  const details = parseOtherDetails(u.other_details);
  const project = normalizeProjectName(u.project || u.compound);
  const compound = normalizeProjectName(u.compound || u.project);
  return {
    ...u,
    compound,
    project,
    unit_number: u.unit_number ? String(u.unit_number).toUpperCase() : u.unit_number,
    name: u.title,
    bedrooms: u.beds,
    bathrooms: u.baths,
    type: u.property_type,
    area_sqft: u.size_m2,
    price_per_night: u.price_fallback,
    photos_link: details.photos_folder_url || '',
    photos_folder_url: details.photos_folder_url || '',
    cover_drive_url: details.cover_drive_url || '',
    destination: u.area,
    location_link: u.source_url,
    facilities: Array.isArray(details.facilities) ? details.facilities : [],
    beach_access_price: u.access_fee_per_adult_egp,
    beach_access_extra_guest: u.access_fee_per_teen_egp,
    beach_access_days: u.access_card_count_included || 7,
    listing_type: normalizeListingType(u.listing_type),
    price_monthly: u.price_monthly_egp != null ? Number(u.price_monthly_egp) : null,
    unit_area: u.size_m2,
    has_nanny_room: !!u.has_nanny_room,
    disable_automatic_reservations: !!u.disable_automatic_reservations,
    listing_unpublished: details.listing_unpublished === true,
  };
}

function parseUnitMinNights(v) {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, 3650) : null;
}

function truthyNanny(v) {
  return v === true || v === 1 || v === '1' || v === 'true' || v === 'on' || v === 'yes';
}

function truthyFlag(v) {
  return truthyNanny(v);
}

function parsePartyCounts(b, { isOwner = false } = {}) {
  const adults = Math.max(0, parseInt(b.adults, 10) || 0);
  const children = Math.max(0, parseInt(b.children, 10) || 0);
  const nannyCount = Math.max(0, parseInt(b.nanny_count ?? b.nanny, 10) || 0);
  if (!isOwner && adults < 1 && (children > 0 || nannyCount > 0 || b.guest_name)) {
    
  }
  return { adults, children, nanny_count: nannyCount };
}

async function resolvePhotosFromBody(b) {
  const folderUrl = b.photos_folder_url || b.drive_folder_url || b.photos_link || null;
  if (!folderUrl) return { folderUrl: null, urls: null };
  const resolved = await resolveDriveFolderPhotos(folderUrl);
  return { folderUrl: String(folderUrl).trim(), urls: resolved.urls };
}


async function resolveExplicitCoverUrl(b) {
  const { resolveDriveFileImage } = require('../../services/drivePhotos');
  const driveLink = String(b.cover_drive_url || b.cover_file_url || '').trim();
  if (driveLink) {
    const resolved = await resolveDriveFileImage(driveLink);
    return { url: resolved.url, driveLink };
  }

  const raw = String(b.cover_url || '').trim();
  if (!raw) return null;

  if (
    /drive\.google\.com|docs\.google\.com/i.test(raw) &&
    !/\/folders\//i.test(raw) &&
    !/folderview|embeddedfolderview/i.test(raw)
  ) {
    const resolved = await resolveDriveFileImage(raw);
    return { url: resolved.url, driveLink: raw };
  }

  if (/^https?:\/\//i.test(raw)) return { url: raw, driveLink: null };
  return null;
}

function ensureCoverInGallery(coverUrl, photoUrls) {
  const urls = Array.isArray(photoUrls) ? [...photoUrls] : [];
  if (!coverUrl) return urls;
  if (urls.includes(coverUrl)) return urls;
  return [coverUrl, ...urls];
}


const STAFF_SELECT = `
  id, username, email, full_name, role, is_active, sales_commission_pct,
  operation_specialist_pct, operation_manager_pct, reservation_manager_pct,
  petty_cash_location, staff_code, base_salary, pending_base_salary,
  salary_change_status, is_first_login, created_at, updated_at, page_access,
  COALESCE(leave_casual_days, 0) AS leave_casual_days,
  COALESCE(leave_annual_days, 0) AS leave_annual_days,
  COALESCE(leave_unpaid_days, 0) AS leave_unpaid_days,
  COALESCE(holiday_access, 'auto') AS holiday_access,
  manager_id,
  COALESCE(days_off, '{}') AS days_off,
  to_char(shift_start, 'HH24:MI') AS shift_start,
  to_char(shift_end, 'HH24:MI') AS shift_end,
  pay_basis,
  weekly_hours::float AS weekly_hours,
  weekly_hours_since::text AS weekly_hours_since,
  hire_date::text AS hire_date
`;

function assertCanAssignRole(actorRole, targetRole) {
  if (isUnitAcquisitionRole(actorRole)) {
    if (targetRole !== 'owner') {
      const err = new Error('Unit acquisition can only create owner accounts');
      err.status = 403;
      throw err;
    }
    return;
  }
  if (targetRole === 'admin' && actorRole !== 'admin') {
    const err = new Error('Only a CEO can create or assign the CEO role');
    err.status = 403;
    throw err;
  }
  if (targetRole === 'hr_supervisor' && actorRole !== 'admin') {
    const err = new Error('Only a CEO can create or assign the HR Manager role');
    err.status = 403;
    throw err;
  }
  if (targetRole === 'finance_manager' && actorRole !== 'admin') {
    const err = new Error('Only a CEO can create or assign the Financial Manager role');
    err.status = 403;
    throw err;
  }
  // Website and manual reservations were merged into 'reservations' (migration 147).
  const allowed = [
    'admin',
    'reservations',
    'reservations_manager',
    'operations',
    'operations_supervisor',
    'resale',
    'resale_manager',
    'unit_acquisition_agent',
    'unit_acquisition_manager',
    'finance',
    'finance_manager',
    'hr',
    'hr_supervisor',
    'owners_relations',
    'owner',
    'marketing_pr',
    'web_developer',
  ];
  if (!allowed.includes(targetRole)) {
    const err = new Error(
      'Invalid role. Use admin, reservations, reservations_manager, unit_acquisition_agent, unit_acquisition_manager, operations, operations_supervisor, resale, resale_manager, finance, finance_manager, hr, hr_supervisor, owners_relations, marketing_pr, web_developer, or owner.'
    );
    err.status = 400;
    throw err;
  }
  if (
    isHrTeamRole(actorRole) &&
    ![
      'reservations',
      'reservations_manager',
      'operations',
      'operations_supervisor',
      'resale',
      'resale_manager',
      'unit_acquisition_agent',
      'unit_acquisition_manager',
      'marketing_pr',
      'web_developer',
      'hr',
    ].includes(targetRole)
  ) {
    const err = new Error(
      'HR can only create reservation, operations, resale, unit acquisition, marketing, web developer, or HR users'
    );
    err.status = 403;
    throw err;
  }
  if (isHrTeamRole(actorRole) && targetRole === 'owner') {
    const err = new Error('HR can only create staff accounts');
    err.status = 403;
    throw err;
  }
}

function isReservationAgentRole(role) {
  return ['reservations_web', 'reservations_manual', 'reservations'].includes(String(role || ''));
}

function usesCommissionPct(role) {
  return isReservationAgentRole(role) || role === 'resale';
}

async function parseManagerId(raw, selfId) {
  return parseSingleManagerId(raw, selfId);
}

function parseAgentCommissionPct(b, role) {
  if (!usesCommissionPct(role)) {
    return b.sales_commission_pct != null && b.sales_commission_pct !== ''
      ? parseFloat(b.sales_commission_pct)
      : 0;
  }
  if (b.sales_commission_pct === '' || b.sales_commission_pct == null) {
    const err = new Error('Commission % is required for this role');
    err.status = 400;
    throw err;
  }
  const pct = parseFloat(b.sales_commission_pct);
  if (Number.isNaN(pct) || pct < 0 || pct > 100) {
    const err = new Error('Commission % must be between 0 and 100');
    err.status = 400;
    throw err;
  }
  return pct;
}

function badRequest(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

/**
 * Shift and pay basis from a create / edit body. Every staff member has a shift (start and end). Pay is
 * either by shifts and attendance, or by hours per week (then the weekly hours are required).
 * Returns only what the body sets; `existing` fills the rest on an edit.
 */
function parseShiftAndPay(b, existing = null) {
  const out = {};
  const timeOf = (value, label) => {
    const m = parseHhMm(value);
    if (m == null) throw badRequest(`${label} must be a time like 09:00`);
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  };
  const start = b.shift_start !== undefined && b.shift_start !== '' ? timeOf(b.shift_start, 'Shift start') : existing?.shift_start ?? '11:00';
  const end = b.shift_end !== undefined && b.shift_end !== '' ? timeOf(b.shift_end, 'Shift end') : existing?.shift_end ?? '19:00';
  if (parseHhMm(end) <= parseHhMm(start)) throw badRequest('The shift must end after it starts');
  out.shift_start = start;
  out.shift_end = end;

  const basis = b.pay_basis !== undefined && b.pay_basis !== '' ? String(b.pay_basis) : existing?.pay_basis || 'shift';
  if (!['shift', 'weekly_hours'].includes(basis)) throw badRequest('Choose how this person is paid: by shifts and attendance, or by hours per week');
  out.pay_basis = basis;
  if (basis === 'weekly_hours') {
    const raw = b.weekly_hours !== undefined && b.weekly_hours !== '' && b.weekly_hours != null ? b.weekly_hours : existing?.weekly_hours;
    const hours = Number(raw);
    if (!(hours > 0) || hours > 84) throw badRequest('Enter the hours per week (more than 0, up to 84)');
    out.weekly_hours = Math.round(hours * 100) / 100;
    // The week's hours count from the day someone is put on hours per week.
    out.weekly_hours_since = existing?.pay_basis === 'weekly_hours' && existing?.weekly_hours_since
      ? String(existing.weekly_hours_since).slice(0, 10)
      : cairoParts().date;
  } else {
    out.weekly_hours = null;
    out.weekly_hours_since = null;
  }
  return out;
}

function assertCanMutateAccount(actor, existingRole) {
  if (isUnitAcquisitionRole(actor) && existingRole !== 'owner') {
    const err = new Error('Unit acquisition can only manage owner accounts');
    err.status = 403;
    throw err;
  }
  if (isHrTeamRole(actor?.role) && existingRole === 'owner') {
    const err = new Error('HR can only manage staff accounts');
    err.status = 403;
    throw err;
  }
}

router.get('/users', requireRoles(...USER_ACCOUNT_ROLES), async (req, res, next) => {
  try {
    let sql = `SELECT ${STAFF_SELECT} FROM staff_users`;
    if (isUnitAcquisitionRole(req.user)) sql += ` WHERE role = 'owner'`;
    else if (isHrTeamRole(req.user.role)) sql += ` WHERE role <> 'owner'`;
    sql += ` ORDER BY id`;
    const { rows } = await query(sql);
    sendList(
      res,
      (await attachManagerIds(rows)).map((r) => ({
        ...r,
        is_first_login: Boolean(Number(r.is_first_login)),
      }))
    );
  } catch (e) {
    next(e);
  }
});

router.post('/users', requireRoles(...USER_ACCOUNT_ROLES), async (req, res, next) => {
  try {
    const b = req.body || {};
    const full_name = String(b.full_name || b.name || '').trim();
    let email = String(b.email || '').trim().toLowerCase();
    const role = String(b.role || '').trim();
    const isOwner = role === 'owner';
    const baseSalaryRaw = b.base_salary;
    const baseSalary =
      baseSalaryRaw == null || baseSalaryRaw === ''
        ? isOwner
          ? 0
          : NaN
        : parseFloat(baseSalaryRaw);
    if (!full_name || !role) {
      return res.status(400).json({ error: 'Name and role are required' });
    }
    if (!email && !isOwner) {
      return res.status(400).json({ error: 'Name, email, and role are required' });
    }
    if (Number.isNaN(baseSalary) || baseSalary < 0) {
      return res.status(400).json({ error: 'Fixed base salary is required' });
    }
    assertCanAssignRole(req.user.role, role);
    let agentCommissionPct;
    try {
      agentCommissionPct = parseAgentCommissionPct(b, role);
    } catch (err) {
      return res.status(err.status || 400).json({ error: err.message });
    }
    const pettyCashScope = role === 'operations_supervisor' ? normalizePettyCashScope(b.petty_cash_location) : null;
    if (role === 'operations_supervisor' && !pettyCashScope) {
      return res.status(400).json({ error: 'Choose which petty cash this operations manager can see' });
    }

    // Staff IDs are generated from the role (RS-4827); CEOs have none; owners keep a typed code if given.
    const staff_code = isOwner ? normalizeStaffCode(b.staff_code) : await generateUniqueStaffCode(role);
    const daysOff = normalizeDaysOff(b.days_off);
    // CEOs aren't on attendance, so they have no days off to set.
    if (!isOwner && role !== 'admin' && !daysOff.length) {
      return res.status(400).json({ error: 'Choose at least one day off' });
    }
    await assertStaffCodeAvailable(staff_code);
    // Hiring date: required for staff on the team; owners and CEOs may leave it blank.
    const hireDate = parseHireDate(b.hire_date, { required: !isOwner && role !== 'admin' });
    // CEOs and owners aren't on attendance: they keep the defaults.
    const shiftPay = isOwner || role === 'admin' ? parseShiftAndPay({}) : parseShiftAndPay(b);

    let username = String(b.username || b.phone || '').trim();
    if (isOwner) {
      const { normalizeOwnerPhone } = require('../../lib/ownerPhone');
      const phone = normalizeOwnerPhone(username) || normalizeOwnerPhone(b.phone);
      if (!phone) {
        return res.status(400).json({ error: 'Owners require a valid phone number as username' });
      }
      username = phone;
      if (!email) email = `owner.${phone}@soul.owners.local`;
    } else {
      if (!username) username = email;
      username = username.toLowerCase();
    }
    const tempPassword = generateTempPassword();
    const hash = await bcrypt.hash(tempPassword, 10);
    const { managerId, managerIds } = await resolveStaffManagers(b, role);

    const { rows } = await query(
      `INSERT INTO staff_users (
         username, password_hash, email, full_name, role, staff_code,
         base_salary, salary_change_status, is_first_login, is_active,
         sales_commission_pct, leave_casual_days, leave_annual_days, leave_unpaid_days, manager_id,
         petty_cash_location, days_off, shift_start, shift_end, pay_basis, weekly_hours, weekly_hours_since,
         hire_date
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,'none',1,1,$8,COALESCE($9,0),COALESCE($10,0),COALESCE($11,0),$12,$13,$14::text[],
                 $15::time,$16::time,$17,$18,$19::date,$20::date)
       RETURNING ${STAFF_SELECT}`,
      [
        username,
        hash,
        email,
        full_name,
        role,
        staff_code,
        baseSalary,
        agentCommissionPct,
        b.leave_casual_days != null && b.leave_casual_days !== '' ? parseInt(b.leave_casual_days, 10) || 0 : 0,
        b.leave_annual_days != null && b.leave_annual_days !== '' ? parseInt(b.leave_annual_days, 10) || 0 : 0,
        b.leave_unpaid_days != null && b.leave_unpaid_days !== '' ? parseInt(b.leave_unpaid_days, 10) || 0 : 0,
        managerId ?? null,
        pettyCashScope,
        daysOff,
        shiftPay.shift_start,
        shiftPay.shift_end,
        shiftPay.pay_basis,
        shiftPay.weekly_hours,
        shiftPay.weekly_hours_since,
        hireDate,
      ]
    );

    if (!isOwner) {
      await syncStaffManagers(rows[0].id, role, managerIds);
    }

    const user = { ...(await attachManagerIds([rows[0]]))[0], is_first_login: true };
    let linkedUnits = [];
    let unitLinkError = null;
    if (isOwner && Array.isArray(b.unit_ids) && b.unit_ids.length) {
      try {
        linkedUnits = await setOwnerUnits(user.id, b.unit_ids);
      } catch (linkErr) {
        unitLinkError = linkErr.message || 'Could not link units';
      }
    }
    res.status(201).json({
      ...user,
      temporaryPassword: tempPassword,
      staffId: staff_code,
      unit_count: linkedUnits.length,
      units: linkedUnits,
      ...(unitLinkError ? { unitLinkError } : {}),
    });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    if (e.code === '23505') {
      return res.status(409).json({ error: 'Username, email, or staff ID already exists' });
    }
    next(e);
  }
});

router.patch('/users/:id', requireRoles(...USER_ACCOUNT_ROLES), async (req, res, next) => {
  try {
    const b = req.body || {};
    const { rows: existingRows } = await query(
      `SELECT * FROM staff_users WHERE id = $1`,
      [req.params.id]
    );
    const existing = existingRows[0];
    if (!existing) return res.status(404).json({ error: 'Not found' });
    try {
      assertCanMutateAccount(req.user, existing.role);
    } catch (err) {
      return res.status(err.status || 403).json({ error: err.message });
    }

    if (isHrTeamRole(req.user.role) && existing.role === 'admin') {
      return res.status(403).json({ error: 'HR cannot edit admin accounts' });
    }

    let nextRole = b.role != null ? String(b.role) : existing.role;
    // Only enforce role-assignment rules when the role actually changes.
    // HR must be able to edit Staff ID and other fields on existing managers without re-assigning the role.
    if (b.role != null && nextRole !== existing.role) {
      assertCanAssignRole(req.user.role, nextRole);
    }

    const salaryChanged =
      b.base_salary != null &&
      b.base_salary !== '' &&
      Number(b.base_salary) !== Number(existing.base_salary);
    const casualChanged =
      b.leave_casual_days != null &&
      b.leave_casual_days !== '' &&
      parseInt(b.leave_casual_days, 10) !== Number(existing.leave_casual_days || 0);
    const annualChanged =
      b.leave_annual_days != null &&
      b.leave_annual_days !== '' &&
      parseInt(b.leave_annual_days, 10) !== Number(existing.leave_annual_days || 0);
    const unpaidChanged =
      b.leave_unpaid_days != null &&
      b.leave_unpaid_days !== '' &&
      parseInt(b.leave_unpaid_days, 10) !== Number(existing.leave_unpaid_days || 0);
    const existingShiftPay = {
      shift_start: existing.shift_start ? String(existing.shift_start).slice(0, 5) : '11:00',
      shift_end: existing.shift_end ? String(existing.shift_end).slice(0, 5) : '19:00',
      pay_basis: existing.pay_basis || 'shift',
      weekly_hours: existing.weekly_hours != null ? Number(existing.weekly_hours) : null,
      weekly_hours_since: existing.weekly_hours_since
        ? (existing.weekly_hours_since instanceof Date
          ? existing.weekly_hours_since.toISOString().slice(0, 10)
          : String(existing.weekly_hours_since).slice(0, 10))
        : null,
    };
    let shiftPay;
    try {
      shiftPay = parseShiftAndPay(b, existingShiftPay);
    } catch (err) {
      return res.status(err.status || 400).json({ error: err.message });
    }
    const payBasisChanged =
      shiftPay.pay_basis !== existingShiftPay.pay_basis ||
      Number(shiftPay.weekly_hours || 0) !== Number(existingShiftPay.weekly_hours || 0);
    if (salaryChanged || casualChanged || annualChanged || unpaidChanged || payBasisChanged) {
      // HR / HR Manager may change pay and leave for any staff (including themselves).
      if (!isHrTeamRole(req.user.role)) {
        assertCanEditStaffCompensation(req.user, existing.id, 'salary or holiday balances');
      }
    }

    let nextCommissionPct = existing.sales_commission_pct;
    if (b.sales_commission_pct != null || usesCommissionPct(nextRole)) {
      try {
        
        const payload =
          b.sales_commission_pct != null && b.sales_commission_pct !== ''
            ? b
            : { sales_commission_pct: existing.sales_commission_pct };
        nextCommissionPct = parseAgentCommissionPct(payload, nextRole);
      } catch (err) {
        return res.status(err.status || 400).json({ error: err.message });
      }
    }

    let baseSalary = existing.base_salary;
    let pendingSalary = existing.pending_base_salary;
    let salaryStatus = existing.salary_change_status || 'none';

    if (b.base_salary != null && b.base_salary !== '' && Number(b.base_salary) !== Number(existing.base_salary)) {
      const requested = parseFloat(b.base_salary);
      if (Number.isNaN(requested) || requested < 0) {
        return res.status(400).json({ error: 'Invalid base salary' });
      }
      if (appliesSalaryImmediately(req.user)) {
        baseSalary = requested;
        pendingSalary = null;
        salaryStatus = 'none';
      } else {
        pendingSalary = requested;
        salaryStatus = 'pending';
      }
    }

    let casualDays = existing.leave_casual_days ?? 0;
    let annualDays = existing.leave_annual_days ?? 0;
    let unpaidDays = existing.leave_unpaid_days ?? 0;
    if (b.leave_casual_days != null && b.leave_casual_days !== '') {
      const n = parseInt(b.leave_casual_days, 10);
      if (Number.isNaN(n) || n < 0) return res.status(400).json({ error: 'Invalid casual leave balance' });
      casualDays = n;
    }
    if (b.leave_annual_days != null && b.leave_annual_days !== '') {
      const n = parseInt(b.leave_annual_days, 10);
      if (Number.isNaN(n) || n < 0) return res.status(400).json({ error: 'Invalid annual leave balance' });
      annualDays = n;
    }
    if (b.leave_unpaid_days != null && b.leave_unpaid_days !== '') {
      const n = parseInt(b.leave_unpaid_days, 10);
      if (Number.isNaN(n) || n < 0) return res.status(400).json({ error: 'Invalid unpaid leave balance' });
      unpaidDays = n;
    }

    // Hiring date: only changed when sent; an empty value clears it.
    const hireDateSent = b.hire_date !== undefined;
    const hireDate = hireDateSent ? parseHireDate(b.hire_date) : null;

    let daysOff = null;
    if (b.days_off !== undefined) {
      daysOff = normalizeDaysOff(b.days_off);
      if (nextRole !== 'owner' && nextRole !== 'admin' && !daysOff.length) {
        return res.status(400).json({ error: 'Choose at least one day off' });
      }
    }

    // Staff IDs follow the role: a new role gets its prefix with the same 4 digits; CEOs have none.
    let staffCode = existing.staff_code || null;
    if (nextRole === 'owner') {
      if (b.staff_code !== undefined) {
        staffCode = normalizeStaffCode(b.staff_code);
        await assertStaffCodeAvailable(staffCode, existing.id);
      }
    } else if (!hasStaffId(nextRole)) {
      staffCode = null;
    } else {
      const digits = staffCodeDigits(existing.staff_code);
      const samePrefix = digits && String(existing.staff_code).toUpperCase().startsWith(`${ROLE_PREFIX[nextRole]}-`);
      if (!samePrefix) staffCode = await generateUniqueStaffCode(nextRole, { keepDigits: digits, exceptId: existing.id });
    }

    const managerPayloadProvided = b.manager_id !== undefined || b.manager_ids !== undefined;
    const roleChanged = nextRole !== existing.role;
    let nextManagerId = existing.manager_id;
    let managerIdsToSync = null;

    if (nextRole === 'owner') {
      nextManagerId = null;
      managerIdsToSync = [];
    } else if (managerPayloadProvided || roleChanged) {
      const bodyForManagers = managerPayloadProvided
        ? b
        : supportsMultipleManagers(nextRole)
          ? { manager_ids: await loadManagerIds(existing.id) }
          : { manager_id: existing.manager_id };
      const resolved = await resolveStaffManagers(bodyForManagers, nextRole, existing.id);
      nextManagerId = resolved.managerId ?? null;
      managerIdsToSync = resolved.managerIds;
    }

    const { rows } = await query(
      `UPDATE staff_users SET
         full_name = COALESCE($1, full_name),
         email = COALESCE($2, email),
         role = COALESCE($3, role),
         is_active = COALESCE($4, is_active),
         sales_commission_pct = COALESCE($5, sales_commission_pct),
         operation_specialist_pct = COALESCE($6, operation_specialist_pct),
         operation_manager_pct = COALESCE($7, operation_manager_pct),
         reservation_manager_pct = COALESCE($8, reservation_manager_pct),
         petty_cash_location = COALESCE($9, petty_cash_location),
         base_salary = $10,
         pending_base_salary = $11,
         salary_change_status = $12,
         leave_casual_days = $13,
         leave_annual_days = $14,
         leave_unpaid_days = $15,
         staff_code = $16,
         manager_id = $17,
         days_off = COALESCE($19::text[], days_off),
         shift_start = $20::time,
         shift_end = $21::time,
         pay_basis = $22,
         weekly_hours = $23,
         weekly_hours_since = $24::date,
         hire_date = CASE WHEN $25::boolean THEN $26::date ELSE hire_date END,
         updated_at = now()
       WHERE id = $18
       RETURNING ${STAFF_SELECT}`,
      [
        b.full_name ?? null,
        b.email ?? null,
        b.role != null ? nextRole : null,
        b.is_active != null ? b.is_active : null,
        nextCommissionPct,
        b.operation_specialist_pct ?? null,
        b.operation_manager_pct ?? null,
        b.reservation_manager_pct ?? null,
        b.petty_cash_location !== undefined ? normalizePettyCashScope(b.petty_cash_location) : null,
        baseSalary,
        pendingSalary,
        salaryStatus,
        casualDays,
        annualDays,
        unpaidDays,
        staffCode,
        nextManagerId,
        req.params.id,
        daysOff,
        shiftPay.shift_start,
        shiftPay.shift_end,
        shiftPay.pay_basis,
        shiftPay.weekly_hours,
        shiftPay.weekly_hours_since,
        hireDateSent,
        hireDate,
      ]
    );
    if (nextRole !== 'owner' && managerIdsToSync !== null) {
      await syncStaffManagers(existing.id, nextRole, managerIdsToSync);
    } else if (nextRole !== 'owner' && !supportsMultipleManagers(nextRole)) {
      await syncStaffManagers(existing.id, nextRole, nextManagerId ? [nextManagerId] : []);
    }
    const enriched = (await attachManagerIds([rows[0]]))[0];
    res.json({ ...enriched, is_first_login: Boolean(Number(enriched.is_first_login)) });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    if (e.code === '23505') {
      return res.status(409).json({ error: 'Username, email, or staff ID already exists' });
    }
    next(e);
  }
});

router.put('/users/:id', requireRoles(...USER_ACCOUNT_ROLES), async (req, res, next) => {
  const patchLayer = router.stack.find(
    (l) => l.route && l.route.path === '/users/:id' && l.route.methods.patch
  );
  if (!patchLayer) return next(new Error('PATCH /users/:id handler missing'));
  return patchLayer.route.stack[patchLayer.route.stack.length - 1].handle(req, res, next);
});

/** CEO only: set which pages a staff member can open and how (null = follow their role). */
router.put('/users/:id/page-access', requireRoles('admin'), async (req, res, next) => {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Only the CEO can change page access' });
    const { sanitizePageAccess } = require('../../lib/pageAccess');
    const { rows: existingRows } = await query(`SELECT id, role, page_access FROM staff_users WHERE id = $1`, [req.params.id]);
    const existing = existingRows[0];
    if (!existing) return res.status(404).json({ error: 'Not found' });
    if (existing.role === 'admin' || existing.role === 'owner') {
      return res.status(400).json({ error: 'CEO and owner accounts always follow their role' });
    }
    const pageAccess = sanitizePageAccess(req.body?.page_access ?? null);
    const { rows } = await query(
      `UPDATE staff_users SET page_access = $2::jsonb, updated_at = now() WHERE id = $1 RETURNING ${STAFF_SELECT}`,
      [req.params.id, pageAccess == null ? null : JSON.stringify(pageAccess)]
    );
    await logAudit({
      userId: req.user.id,
      action: 'UPDATE_USER_ACCESS',
      entityType: 'staff_user',
      entityId: req.params.id,
      details: {
        staff_name: rows[0]?.full_name || null,
        mode: pageAccess == null ? 'role defaults' : 'custom',
        pages: pageAccess == null ? null : Object.keys(pageAccess).length,
        before: existing.page_access || null,
        after: pageAccess,
      },
    });
    res.json({ ...rows[0], is_first_login: Boolean(Number(rows[0].is_first_login)) });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    next(e);
  }
});

router.post('/users/:id/approve-salary', requireRoles('admin'), async (req, res, next) => {
  try {
    const { rows } = await query(
      `UPDATE staff_users SET
         base_salary = COALESCE(pending_base_salary, base_salary),
         pending_base_salary = NULL,
         salary_change_status = 'approved',
         updated_at = now()
       WHERE id = $1 AND salary_change_status = 'pending'
       RETURNING ${STAFF_SELECT}`,
      [req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'No pending salary change' });
    res.json({ ...rows[0], is_first_login: Boolean(Number(rows[0].is_first_login)) });
  } catch (e) {
    next(e);
  }
});

router.post('/users/:id/reject-salary', requireRoles('admin'), async (req, res, next) => {
  try {
    const { rows } = await query(
      `UPDATE staff_users SET
         pending_base_salary = NULL,
         salary_change_status = 'rejected',
         updated_at = now()
       WHERE id = $1 AND salary_change_status = 'pending'
       RETURNING ${STAFF_SELECT}`,
      [req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'No pending salary change' });
    res.json({ ...rows[0], is_first_login: Boolean(Number(rows[0].is_first_login)) });
  } catch (e) {
    next(e);
  }
});

router.put('/users/:id/reset-password', requireRoles(...USER_ACCOUNT_ROLES), async (req, res, next) => {
  try {
    const { rows: existingRows } = await query(`SELECT role, email FROM staff_users WHERE id = $1`, [
      req.params.id,
    ]);
    if (!existingRows[0]) return res.status(404).json({ error: 'Not found' });
    try {
      assertCanMutateAccount(req.user, existingRows[0].role);
    } catch (err) {
      return res.status(err.status || 403).json({ error: err.message });
    }
    if (isHrTeamRole(req.user.role) && existingRows[0].role === 'admin') {
      return res.status(403).json({ error: 'HR cannot reset CEO passwords' });
    }

    const newPassword = req.body?.new_password || generateTempPassword();
    if (req.body?.new_password && !passwordPolicyOk(newPassword, existingRows[0].email)) {
      return res.status(400).json({ error: passwordPolicyMessage() });
    }
    const hash = await bcrypt.hash(newPassword, 10);
    await query(
      `UPDATE staff_users
       SET password_hash = $1, is_first_login = 1, updated_at = now()
       WHERE id = $2`,
      [hash, req.params.id]
    );
    // Invalidate every existing staff JWT for this account.
    await bumpStaffAuthSessions(req.params.id);
    res.json({ ok: true, temporaryPassword: newPassword });
  } catch (e) {
    next(e);
  }
});

router.delete('/users/:id', requireRoles(...HR_ROUTE_ROLES), async (req, res, next) => {
  const targetId = Number(req.params.id);
  const actorId = Number(req.user.id);
  try {
    if (targetId === actorId) {
      return res.status(400).json({ error: 'Cannot delete your own account' });
    }
    const { rows: existingRows } = await query(
      `SELECT id, username, role FROM staff_users WHERE id = $1`,
      [targetId]
    );
    if (!existingRows[0]) return res.status(404).json({ error: 'Not found' });
    if (isHrTeamRole(req.user.role) && existingRows[0].role === 'owner') {
      return res.status(403).json({ error: 'HR can only delete staff accounts' });
    }
    if (isHrTeamRole(req.user.role) && existingRows[0].role === 'admin') {
      return res.status(403).json({ error: 'HR cannot delete CEO accounts' });
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await detachStaffUserReferences(client, targetId, actorId);
      const { rows } = await client.query(
        `DELETE FROM staff_users WHERE id = $1 RETURNING id, username`,
        [targetId]
      );
      await client.query('COMMIT');
      res.json({ ok: true, deleted: rows[0] });
    } catch (err) {
      await client.query('ROLLBACK');
      throw asStaffDeleteError(err);
    } finally {
      client.release();
    }
  } catch (e) {
    next(e);
  }
});


/** How many units are published, unpublished (taken off the site) and still drafts. */
router.get('/units/status-counts', async (req, res, next) => {
  try {
    const params = [];
    let where = 'TRUE';
    const { listing_type } = req.query;
    if (listing_type && String(listing_type).toLowerCase() !== 'all') {
      params.push(normalizeListingType(listing_type));
      where = `COALESCE(listing_type, 'rent') = $1`;
    }
    const unpublished = `(other_details ~* '"listing_unpublished"[[:space:]]*:[[:space:]]*true')`;
    const { rows } = await query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE status = 'published')::int AS published,
              COUNT(*) FILTER (WHERE ${unpublished})::int AS unpublished,
              COUNT(*) FILTER (WHERE status = 'draft' AND NOT ${unpublished})::int AS draft
       FROM units WHERE ${where}`,
      params
    );
    res.json(rows[0] || { total: 0, published: 0, unpublished: 0, draft: 0 });
  } catch (e) {
    next(e);
  }
});

router.get('/units', async (req, res, next) => {
  try {
    const { search, status, ops_status, project, area, destination, bedrooms, listing_type } = req.query;
    const where = ['TRUE'];
    const params = [];
    let i = 1;
    if (search) {
      where.push(`(title ILIKE $${i} OR unit_number ILIKE $${i} OR owner_name ILIKE $${i} OR compound ILIKE $${i})`);
      params.push(`%${search}%`);
      i++;
    }
    if (status) {
      if (['available', 'occupied', 'maintenance'].includes(status)) {
        where.push(`ops_status = $${i++}`);
        params.push(status);
      } else if (status === 'unpublished') {
        where.push(`(other_details ~* '"listing_unpublished"[[:space:]]*:[[:space:]]*true')`);
      } else if (status === 'draft') {
        where.push(`status = 'draft'`);
        where.push(`NOT (other_details ~* '"listing_unpublished"[[:space:]]*:[[:space:]]*true')`);
      } else {
        where.push(`status = $${i++}`);
        params.push(status);
      }
    }
    if (ops_status && ['available', 'occupied', 'needs_cleaning', 'maintenance'].includes(String(ops_status))) {
      where.push(`ops_status = $${i++}`);
      params.push(String(ops_status));
    }
    if (project) {
      where.push(`(project ILIKE $${i} OR compound ILIKE $${i})`);
      params.push(project);
      i++;
    }
    const areaFilter = area || destination;
    if (areaFilter) {
      where.push(`area ILIKE $${i}`);
      params.push(areaFilter);
      i++;
    }
    if (bedrooms !== undefined && bedrooms !== '') {
      where.push(`beds = $${i++}`);
      params.push(Number(bedrooms));
    }
    // No listing_type = every unit (short- and long-term both take PMS reservations).
    if (listing_type && String(listing_type).toLowerCase() !== 'all') {
      where.push(`COALESCE(listing_type, 'rent') = $${i++}`);
      params.push(normalizeListingType(listing_type));
    }

    const { rows } = await query(
      `SELECT id, slug, title, status, ops_status, compound, project, area, beds, baths, guests,
              size_m2, floor, view, property_type, wp_post_id, cover_url, photo_urls, amenities,
              short_description, the_property, source_url, other_details, owner_name, owner_email,
              owner_phone, commission_mode, company_commission_pct, company_commission_owner_pct,
              commission_tenant_pct, utilities_cost, internal_code, unit_number, price_fallback,
              cleaning_fee_egp, service_fee_percent, security_deposit_egp,
              access_fee_per_adult_egp, access_fee_per_teen_egp, access_card_count_included,
              min_nights, notes, listing_type, has_nanny_room, price_monthly_egp,
              disable_automatic_reservations, created_at
       FROM units
       WHERE ${where.join(' AND ')}
       ORDER BY created_at DESC`,
      params
    );
    sendList(res, await enrichUnitsWithBeachPolicy(rows.map(mapUnitRow)));
  } catch (e) {
    next(e);
  }
});

router.get('/units/projects', async (_req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT DISTINCT COALESCE(project, compound) AS project FROM units ORDER BY 1`
    );
    res.json(rows.map((r) => r.project).filter(Boolean));
  } catch (e) {
    next(e);
  }
});

router.post('/units', requireRoles(...UNIT_EDITOR_ROLES), async (req, res, next) => {
  try {
    const b = req.body;
    const title = toText(b.title || b.name);
    const compound = normalizeProjectName(toText(b.compound || b.project || b.projectName));
    const area = toText(b.area || b.destination, 'North Coast');
    if (!title) return res.status(400).json({ error: 'Unit name is required' });
    if (!compound) return res.status(400).json({ error: 'Project is required' });

    const { housekeepingFeeForType } = require('../../lib/housekeeping');
    const propertyType = normalizePropertyType(toText(b.property_type || b.type));
    const cleaningFee = housekeepingFeeForType(propertyType);
    const listingType = normalizeListingType(b.listing_type);
    const isLongTerm = listingType === LONG_TERM;
    if (isLongTerm && !canManageLongTermUnits(req.user)) {
      return res.status(403).json({ error: LONG_TERM_UNIT_FORBIDDEN });
    }
    const sizeM2 = toNum(b.size_m2 || b.area_sqft || b.unit_area, { int: true });
    const priceFallback = isLongTerm
      ? null
      : toNum(b.price_per_night || b.price_fallback, { int: true });
    const priceMonthly = isLongTerm ? toNum(b.price_monthly_egp ?? b.price_monthly) : null;
    const beds = toNum(b.beds ?? b.bedrooms, { int: true, fallback: 1 });
    const baths = toNum(b.baths ?? b.bathrooms, { int: true, fallback: 1 });
    const hasNannyRoom = truthyNanny(b.has_nanny_room);
    const disableAutomaticReservations = truthyFlag(b.disable_automatic_reservations);
    const guests = guestsFromBedrooms(beds, hasNannyRoom);

    const slug = toText(b.slug) || slugify(title || `unit-${Date.now()}`);
    const amenities = normalizeTagList(b.amenities);
    
    const facilities = undefined;
    // Beach access is configured on the project, not the unit.
    const beachOverride = beachAccessPersistValues();
    const beachPrice = beachOverride.adult;
    const beachExtra = beachOverride.extra;
    const beachDays = beachOverride.days;
    let photoUrls = Array.isArray(b.photo_urls) ? b.photo_urls : [];
    let coverUrl = null;
    let coverDriveLink = null;
    const explicitCover = await resolveExplicitCoverUrl(b);
    if (explicitCover) {
      coverUrl = explicitCover.url;
      coverDriveLink = explicitCover.driveLink;
    }
    let folderUrl = b.photos_folder_url || b.drive_folder_url || null;
    if (folderUrl) {
      const resolved = await resolvePhotosFromBody({ photos_folder_url: folderUrl });
      folderUrl = resolved.folderUrl;
      photoUrls = resolved.urls || [];
      if (!coverUrl) coverUrl = photoUrls[0] || null;
    }
    photoUrls = ensureCoverInGallery(coverUrl, photoUrls);
    if (!coverUrl && photoUrls.length) coverUrl = photoUrls[0];

    const minNights = isLongTerm
      ? parseUnitMinNights(b.min_nights)
      : await lookupProjectMinNights({
          project: toText(b.project || b.projectName || b.compound, compound),
          compound,
        });
    const utilitiesCost = toNum(b.utilities_cost);
    const unitNumber = normalizeUnitNumber(b.unit_number);
    const view = toText(b.view);
    const floorRaw = b.floor != null && b.floor !== '' ? b.floor : null;
    const description = toText(b.the_property || b.description || b.short_description);
    const locationLink = toText(b.location_link || b.source_url);

    const completeness = resolveListingStatus({
      unit: {
        title,
        compound,
        project: toText(b.project || b.projectName || b.compound, compound),
        area,
        destination: area,
        property_type: propertyType,
        unit_number: unitNumber,
        view,
        beds,
        baths,
        floor: floorRaw,
        guests,
        listing_type: listingType,
        size_m2: sizeM2,
        min_nights: minNights,
        price_fallback: priceFallback,
        price_monthly_egp: priceMonthly,
        utilities_cost: utilitiesCost,
        the_property: description,
        description,
        amenities,
        source_url: locationLink,
        location_link: locationLink,
        cover_url: coverUrl,
        photo_urls: photoUrls,
      },
      hasPrice: isLongTerm ? Number(priceMonthly) > 0 : Number(priceFallback) > 0,
    });
    const status = completeness.status;

    const { rows } = await query(
      `INSERT INTO units (
         slug, title, status, source, compound, project, area, beds, baths, guests, size_m2,
         cover_url, photo_urls, amenities, other_details, short_description, the_property,
         owner_name, owner_email, owner_phone,
         company_commission_pct, company_commission_owner_pct, commission_mode, commission_tenant_pct,
         utilities_cost, ops_status, unit_number, internal_code, created_by_staff, price_fallback,
         property_type, view, floor, source_url, min_nights, cleaning_fee_egp,
         access_fee_per_adult_egp, access_fee_per_teen_egp, access_card_count_included,
         listing_type, has_nanny_room, disable_automatic_reservations, price_monthly_egp
       ) VALUES (
         $1,$2,COALESCE($3,'draft'),'manual',$4,COALESCE($5,$4),COALESCE($6,'North Coast'),
         $7,$8,$9,$10,$11,COALESCE($12::text[], '{}'::text[]),COALESCE($13::text[], '{}'::text[]),$14,$15,$16,
         $17,$18,$19,$20,$21,$22,$23,$24,COALESCE($25,'available'),$26,$27,$28,$29,
         $30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40,$41,$42
       ) RETURNING *`,
      [
        slug,
        title,
        status,
        compound,
        normalizeProjectName(toText(b.project || b.projectName || b.compound, compound)),
        area,
        beds,
        baths,
        guests,
        sizeM2,
        coverUrl,
        photoUrls,
        amenities,
        buildOtherDetails({
          facilities,
          photos_folder_url: folderUrl,
          cover_drive_url: coverDriveLink || String(b.cover_drive_url || b.cover_file_url || '').trim() || undefined,
        }),
        toText(b.short_description),
        description,
        toText(b.owner_name),
        toText(b.owner_email),
        toText(b.owner_phone),
        toNum(b.company_commission_pct, { fallback: 20 }),
        toNum(b.company_commission_owner_pct, { fallback: 10 }),
        b.commission_mode || 'A',
        toNum(b.commission_tenant_pct, { fallback: 0 }),
        utilitiesCost,
        b.ops_status || (['available', 'occupied', 'maintenance'].includes(b.status) ? b.status : 'available'),
        unitNumber,
        toText(b.internal_code || b.uniqueId),
        req.user.id,
        priceFallback,
        propertyType,
        view,
        floorRaw != null ? String(floorRaw) : null,
        locationLink,
        minNights,
        cleaningFee,
        beachPrice,
        beachExtra,
        beachDays,
        listingType,
        hasNannyRoom,
        isLongTerm ? false : disableAutomaticReservations,
        priceMonthly,
      ]
    );
    const payload = await withBeachPolicy(mapUnitRow(rows[0]));
    payload.listing_completeness = {
      complete: completeness.complete,
      missing: completeness.missing,
      status,
    };
    // The minimum nightly price is a floor for reservations; it no longer fills the schedule.
    await logAudit({
      userId: req.user.id,
      action: 'CREATE_UNIT',
      entityType: 'unit',
      entityId: rows[0].id,
      details: { title, status },
    });
    queuePartnerInventoryNotify({ unitId: rows[0].id, previousEligible: false });
    res.status(201).json(payload);
  } catch (e) {
    next(e);
  }
});

async function updateUnitHandler(req, res, next) {
  try {
    const b = req.body;
    const amenities = b.amenities == null ? null : normalizeTagList(b.amenities);
    
    const facilities = undefined;
    const { housekeepingFeeForType } = require('../../lib/housekeeping');

    
    
    const listingStatus = null;
    const opsStatus = b.ops_status
      || (['available', 'occupied', 'maintenance'].includes(b.status) ? b.status : null);

    let beachPrice = null;
    let beachExtra = null;
    let beachDays = null;
    const beachOverride = beachAccessPersistValues();
    if (beachOverride) {
      beachPrice = beachOverride.adult;
      beachExtra = beachOverride.extra;
      beachDays = beachOverride.days;
    }

    const { rows: existingRows } = await query(
      `SELECT * FROM units WHERE id = $1`,
      [req.params.id]
    );
    if (!existingRows[0]) return res.status(404).json({ error: 'Not found' });

    const listingType = normalizeListingType(existingRows[0].listing_type);
    const isLongTerm = listingType === LONG_TERM;

    const propertyType = normalizePropertyType(
      toText(b.property_type || b.type) || existingRows[0].property_type
    );
    const cleaningFee = housekeepingFeeForType(propertyType);
    const nextProject = normalizeProjectName(
      toText(b.project || b.projectName || b.compound) ||
        existingRows[0].project ||
        existingRows[0].compound
    );
    const nextCompound = normalizeProjectName(
      toText(b.compound || b.project || b.projectName) ||
        existingRows[0].compound ||
        existingRows[0].project
    );
    const nextArea = toText(b.area || b.destination) || existingRows[0].area;
    const minNights = isLongTerm
      ? b.min_nights !== undefined
        ? parseUnitMinNights(b.min_nights)
        : existingRows[0].min_nights
      : await lookupProjectMinNights({
          project: nextProject,
          compound: nextCompound,
        });
    const priceMonthlyProvided =
      isLongTerm && (b.price_monthly_egp !== undefined || b.price_monthly !== undefined);
    const priceMonthly = priceMonthlyProvided
      ? toNum(b.price_monthly_egp ?? b.price_monthly)
      : null;

    const nextBeds =
      b.beds !== undefined || b.bedrooms !== undefined
        ? toNum(b.beds ?? b.bedrooms, { int: true })
        : existingRows[0].beds;
    let photoUrls = b.photo_urls ?? null;
    let coverUrl = null;
    let coverDriveLink;
    const coverLinkProvided =
      b.cover_drive_url !== undefined ||
      b.cover_file_url !== undefined ||
      b.cover_url !== undefined;
    if (coverLinkProvided) {
      const explicitCover = await resolveExplicitCoverUrl(b);
      if (explicitCover) {
        coverUrl = explicitCover.url;
        coverDriveLink = explicitCover.driveLink;
      } else {
        coverDriveLink = '';
      }
    }
    let folderUrl;
    // Only treat an explicit Drive *folder* field as a folder scrape trigger.
    // Never fall back to photos_link / cover_url (those may be image URLs).
    const folderProvided =
      b.photos_folder_url !== undefined || b.drive_folder_url !== undefined;
    if (folderProvided) {
      const nextFolder = String(b.photos_folder_url || b.drive_folder_url || '').trim();
      const existingDetails = parseOtherDetails(existingRows[0].other_details);
      const prevFolder = String(existingDetails.photos_folder_url || '').trim();
      if (nextFolder && nextFolder !== prevFolder) {
        const resolved = await resolvePhotosFromBody({ photos_folder_url: nextFolder });
        folderUrl = resolved.folderUrl;
        photoUrls = resolved.urls;
        if (!coverUrl) {
          const existingCover = existingRows[0]?.cover_url || null;
          coverUrl =
            (existingCover && Array.isArray(photoUrls) && photoUrls.includes(existingCover)
              ? existingCover
              : null) ||
            photoUrls?.[0] ||
            null;
        }
      } else if (nextFolder) {
        // Same folder as before — keep gallery; do not re-scrape Drive.
        folderUrl = prevFolder;
      } else {
        folderUrl = '';
      }
    }
    if (coverUrl && Array.isArray(photoUrls)) {
      photoUrls = ensureCoverInGallery(coverUrl, photoUrls);
    } else if (coverUrl && photoUrls == null && !folderUrl) {
      
    }

    const otherDetails = buildOtherDetails({
      facilities: facilities == null ? undefined : facilities,
      photos_folder_url: folderUrl,
      cover_drive_url: coverDriveLink,
      existing: existingRows[0].other_details,
    });

    const { rows } = await query(
      `UPDATE units SET
         title = COALESCE($1, title),
         status = COALESCE($2, status),
         compound = COALESCE($3, compound),
         project = COALESCE($4, project),
         area = COALESCE($5, area),
         beds = COALESCE($6, beds),
         baths = COALESCE($7, baths),
         guests = $8,
         size_m2 = COALESCE($9, size_m2),
         cover_url = COALESCE($10, cover_url),
         photo_urls = COALESCE($11, photo_urls),
         amenities = COALESCE($12, amenities),
         other_details = COALESCE($13, other_details),
         short_description = COALESCE($14, short_description),
         the_property = COALESCE($15, the_property),
         owner_name = COALESCE($16, owner_name),
         owner_email = COALESCE($17, owner_email),
         owner_phone = COALESCE($18, owner_phone),
         commission_mode = COALESCE($19, commission_mode),
         company_commission_pct = COALESCE($20, company_commission_pct),
         company_commission_owner_pct = COALESCE($21, company_commission_owner_pct),
         commission_tenant_pct = COALESCE($22, commission_tenant_pct),
         utilities_cost = COALESCE($23, utilities_cost),
         ops_status = COALESCE($24, ops_status),
         unit_number = COALESCE($25, unit_number),
         internal_code = COALESCE($26, internal_code),
         price_fallback = COALESCE($27, price_fallback),
         property_type = COALESCE($28, property_type),
         view = COALESCE($29, view),
         floor = COALESCE($30, floor),
         source_url = COALESCE($31, source_url),
         min_nights = $32,
         access_fee_per_adult_egp = COALESCE($33, access_fee_per_adult_egp),
         access_fee_per_teen_egp = COALESCE($34, access_fee_per_teen_egp),
         access_card_count_included = COALESCE($35, access_card_count_included),
         cleaning_fee_egp = $36,
         has_nanny_room = COALESCE($38, has_nanny_room),
         disable_automatic_reservations = COALESCE($39, disable_automatic_reservations),
         price_monthly_egp = CASE WHEN $40::boolean THEN $41::numeric ELSE price_monthly_egp END,
         updated_at = now()
       WHERE id = $37 RETURNING *`,
      [
        toText(b.title || b.name),
        listingStatus,
        nextCompound,
        nextProject,
        toText(b.area || b.destination),
        toNum(b.beds ?? b.bedrooms, { int: true }),
        toNum(b.baths ?? b.bathrooms, { int: true }),
        (() => {
          const bedsNum = toNum(b.beds ?? b.bedrooms, { int: true });
          const nextBeds =
            bedsNum != null ? bedsNum : Number(existingRows[0]?.beds);
          const hasNanny =
            b.has_nanny_room !== undefined
              ? truthyNanny(b.has_nanny_room)
              : !!existingRows[0]?.has_nanny_room;
          return guestsFromBedrooms(
            Number.isFinite(nextBeds) ? nextBeds : existingRows[0]?.beds,
            hasNanny
          );
        })(),
        toNum(b.size_m2 || b.area_sqft || b.unit_area, { int: true }),
        coverUrl,
        photoUrls,
        amenities,
        otherDetails,
        b.short_description !== undefined ? toText(b.short_description) : null,
        b.the_property !== undefined || b.description !== undefined
          ? toText(b.the_property || b.description)
          : null,
        b.owner_name !== undefined ? toText(b.owner_name) : null,
        b.owner_email !== undefined ? toText(b.owner_email) : null,
        b.owner_phone !== undefined ? toText(b.owner_phone) : null,
        b.commission_mode || null,
        toNum(b.company_commission_pct),
        toNum(b.company_commission_owner_pct),
        toNum(b.commission_tenant_pct),
        toNum(b.utilities_cost),
        opsStatus,
        b.unit_number !== undefined ? normalizeUnitNumber(b.unit_number) : null,
        b.internal_code !== undefined ? toText(b.internal_code) : null,
        b.price_per_night !== undefined || b.price_fallback !== undefined
          ? toNum(b.price_per_night ?? b.price_fallback, { int: true })
          : null,
        normalizePropertyType(toText(b.property_type || b.type)),
        b.view !== undefined ? toText(b.view) : null,
        b.floor != null && b.floor !== '' ? String(b.floor) : null,
        b.location_link !== undefined || b.source_url !== undefined
          ? toText(b.location_link || b.source_url)
          : null,
        minNights,
        beachPrice,
        beachExtra,
        beachDays,
        cleaningFee,
        req.params.id,
        b.has_nanny_room !== undefined ? truthyNanny(b.has_nanny_room) : null,
        !isLongTerm && b.disable_automatic_reservations !== undefined
          ? truthyFlag(b.disable_automatic_reservations)
          : null,
        priceMonthlyProvided,
        priceMonthly,
      ]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Not found' });
    const synced = await syncUnitListingStatus(req.params.id);
    const payload = await withBeachPolicy(mapUnitRow(synced || rows[0]));
    if (synced?._completeness) {
      payload.listing_completeness = {
        complete: synced._completeness.complete,
        missing: synced._completeness.missing,
        status: synced.status,
      };
    }
    await logAudit({
      userId: req.user.id,
      action: 'UPDATE_UNIT',
      entityType: 'unit',
      entityId: req.params.id,
      details: {
        listing_type: listingType,
        title: payload.title || payload.name,
        changes: diffChanges(existingRows[0], synced || rows[0]),
      },
    });
    queuePartnerInventoryNotify({
      unitId: req.params.id,
      previousEligible: isPartnerFeedUnit(existingRows[0]),
    });
    res.json(payload);
  } catch (e) {
    next(e);
  }
}

router.patch('/units/:id', requireRoles(...UNIT_EDITOR_ROLES), guardLongTermUnit, updateUnitHandler);
router.put('/units/:id', requireRoles(...UNIT_EDITOR_ROLES), guardLongTermUnit, updateUnitHandler);

router.patch('/units/:id/unpublish', requireRoles(...UNIT_EDITOR_ROLES), guardLongTermUnit, async (req, res, next) => {
  try {
    const { rows: existing } = await query(
      `SELECT id, listing_type, status, other_details FROM units WHERE id = $1`,
      [req.params.id]
    );
    if (!existing[0]) return res.status(404).json({ error: 'Not found' });

    const otherDetails = setListingUnpublishedFlag(existing[0].other_details, true);
    const { rows } = await query(
      `UPDATE units SET status = 'draft', other_details = $1, updated_at = now() WHERE id = $2 RETURNING *`,
      [otherDetails, req.params.id]
    );
    await logAudit({
      userId: req.user.id,
      action: 'UNPUBLISH_UNIT',
      entityType: 'unit',
      entityId: req.params.id,
    });
    queuePartnerInventoryNotify({
      unitId: req.params.id,
      previousEligible: isPartnerFeedUnit(existing[0]),
    });
    res.json(await withBeachPolicy(mapUnitRow(rows[0])));
  } catch (e) {
    next(e);
  }
});

router.patch('/units/:id/publish', requireRoles(...UNIT_EDITOR_ROLES), guardLongTermUnit, async (req, res, next) => {
  try {
    const { rows: existing } = await query(
      `SELECT id, listing_type, other_details FROM units WHERE id = $1`,
      [req.params.id]
    );
    if (!existing[0]) return res.status(404).json({ error: 'Not found' });

    const otherDetails = setListingUnpublishedFlag(existing[0].other_details, false);
    await query(
      `UPDATE units SET other_details = $1, updated_at = now() WHERE id = $2`,
      [otherDetails, req.params.id]
    );
    const synced = await syncUnitListingStatus(req.params.id);
    const payload = await withBeachPolicy(mapUnitRow(synced || existing[0]));
    if (synced?._completeness) {
      payload.listing_completeness = {
        complete: synced._completeness.complete,
        missing: synced._completeness.missing,
        status: synced.status,
      };
    }
    await logAudit({
      userId: req.user.id,
      action: 'PUBLISH_UNIT',
      entityType: 'unit',
      entityId: req.params.id,
    });
    queuePartnerInventoryNotify({
      unitId: req.params.id,
      previousEligible: isPartnerFeedUnit(existing[0]),
    });
    res.json(payload);
  } catch (e) {
    next(e);
  }
});

router.delete('/units/:id', requireRoles('admin', ...UNIT_ACQUISITION_ROLES), async (req, res, next) => {
  try {
    const unitId = req.params.id;
    const deleteReservations =
      req.body?.delete_reservations === true ||
      req.body?.delete_reservations === 1 ||
      req.body?.delete_reservations === '1' ||
      req.body?.delete_reservations === 'true' ||
      req.query?.delete_reservations === '1' ||
      req.query?.delete_reservations === 'true';

    const { rows: existing } = await query(
      `SELECT id, slug, status, wp_post_id, COALESCE(listing_type, 'rent') AS listing_type
       FROM units WHERE id = $1`,
      [unitId]
    );
    if (!existing[0]) return res.status(404).json({ error: 'Not found' });
    const wasOnPartnerFeed = isPartnerFeedUnit(existing[0]);
    const removedSlug = existing[0].slug || null;

    const { rows: reservationIds } = await query(
      `SELECT id FROM reservations WHERE unit_id = $1`,
      [unitId]
    );
    const resIds = reservationIds.map((r) => r.id);

    if (resIds.length && !deleteReservations) {
      return res.status(409).json({
        error: `This unit has ${resIds.length} reservation${resIds.length === 1 ? '' : 's'}. Delete them too, or keep the unit.`,
        reservation_count: resIds.length,
      });
    }

    const { rows: moneyRows } = await query(
      `SELECT
         (SELECT COUNT(*)::int FROM payments p
           WHERE p.reservation_id IN (SELECT id FROM reservations WHERE unit_id = $1)) AS payments,
         (SELECT COUNT(*)::int FROM expenses e WHERE e.unit_id = $1) AS expenses,
         (SELECT COUNT(*)::int FROM ledger_lines l
           WHERE l.unit_id = $1 OR l.reservation_id IN (SELECT id FROM reservations WHERE unit_id = $1)) AS ledger_lines,
         (SELECT COUNT(*)::int FROM ar_write_offs w
           WHERE w.reservation_id IN (SELECT id FROM reservations WHERE unit_id = $1)) AS write_offs`,
      [unitId]
    );
    // The ledger and write-offs reference the unit and its reservations; they are kept, so the unit is too.
    if (['payments', 'expenses', 'ledger_lines', 'write_offs'].some((k) => Number(moneyRows[0]?.[k]) > 0)) {
      return res.status(409).json({
        error: 'This unit has payments, expenses or ledger entries. Keep it so the financial history stays on the books.',
      });
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      if (resIds.length) {
        await client.query(
          `UPDATE petty_cash SET linked_reservation_id = NULL
           WHERE linked_reservation_id = ANY($1::int[])`,
          [resIds]
        );
        await client.query(`DELETE FROM commissions WHERE reservation_id = ANY($1::int[])`, [resIds]);
        await client.query('SAVEPOINT delete_housekeeping');
        try {
          await client.query(
            `DELETE FROM housekeeping_tasks WHERE reservation_id = ANY($1::int[])`,
            [resIds]
          );
          await client.query('RELEASE SAVEPOINT delete_housekeeping');
        } catch (_) {
          await client.query('ROLLBACK TO SAVEPOINT delete_housekeeping');
        }
        await client.query(`DELETE FROM reservations WHERE unit_id = $1`, [unitId]);
      }

      await client.query(`UPDATE bookings SET unit_id = NULL WHERE unit_id = $1`, [unitId]);
      await client.query(`DELETE FROM owner_units WHERE unit_id = $1`, [unitId]);
      await client.query(`DELETE FROM reviews WHERE unit_id = $1`, [unitId]);

      const wp = existing[0].wp_post_id;
      if (wp != null) {
        await client.query(`DELETE FROM unit_daily_prices WHERE wp_post_id = $1`, [wp]);
        await client.query(`DELETE FROM unit_blocked_dates WHERE wp_post_id = $1`, [wp]);
      }

      const { rows } = await client.query(`DELETE FROM units WHERE id = $1 RETURNING id`, [unitId]);
      await client.query('COMMIT');
      await logAudit({
        userId: req.user.id,
        action: 'DELETE_UNIT',
        entityType: 'unit',
        entityId: unitId,
        details: { delete_reservations: !!deleteReservations, reservation_count: resIds.length },
      });
      if (wasOnPartnerFeed) {
        queuePartnerInventoryNotify({
          unitId,
          forceRemoved: true,
          removedSlug,
        });
      }
      res.json({ id: rows[0].id, deleted: true, reservations_deleted: deleteReservations ? resIds.length : 0 });
    } catch (inner) {
      try { await client.query('ROLLBACK'); } catch (_) { /* already committed or closed */ }
      throw inner;
    } finally {
      client.release();
    }
  } catch (e) {
    next(e);
  }
});

router.post(
  '/units/:id/photos',
  requireRoles(...UNIT_EDITOR_ROLES),
  guardLongTermUnit,
  upload.array('photos', 20),
  setCloudinaryFolder(FOLDER_UNITS),
  attachCloudinaryUrls,
  async (req, res, next) => {
  try {
    const urls = (req.files || []).map((f) => f.path || f.secure_url).filter(Boolean);
    const { rows } = await query(
      `UPDATE units SET
         photo_urls = photo_urls || $1::text[],
         cover_url = COALESCE(cover_url, $2),
         updated_at = now()
       WHERE id = $3 RETURNING id, cover_url, photo_urls`,
      [urls, urls[0] || null, req.params.id]
    );
    const synced = await syncUnitListingStatus(req.params.id);
    await logAudit({
      userId: req.user.id,
      action: 'UPDATE_UNIT',
      entityType: 'unit',
      entityId: req.params.id,
      details: { photos_added: urls.length },
    });
    res.json({
      ...(rows[0] || {}),
      status: synced?.status,
      listing_completeness: synced?._completeness,
    });
  } catch (e) {
    next(e);
  }
});


router.get('/daily-prices/:unitId', async (req, res, next) => {
  try {
    const { rows: u } = await query(`SELECT wp_post_id FROM units WHERE id = $1`, [req.params.unitId]);
    if (!u[0]?.wp_post_id) return res.status(404).json({ error: 'Unit not found' });
    const { rows } = await query(
      `SELECT date::text AS date, price, currency, source FROM unit_daily_prices
       WHERE wp_post_id = $1 ORDER BY date`,
      [u[0].wp_post_id]
    );
    res.json(rows.map((r) => ({ ...r, unit_id: req.params.unitId, wp_post_id: u[0].wp_post_id })));
  } catch (e) {
    next(e);
  }
});

router.put('/daily-prices/:unitId', requireRoles('admin'), async (req, res, next) => {
  try {
    const { rows: u } = await query(
      `SELECT id, wp_post_id FROM units WHERE id = $1`,
      [req.params.unitId]
    );
    if (!u[0]?.wp_post_id) return res.status(404).json({ error: 'Unit not found' });
    const items = Array.isArray(req.body) ? req.body : req.body.items || [];
    for (const item of items) {
      const { rows: prev } = await query(
        `SELECT price, currency, source FROM unit_daily_prices WHERE wp_post_id = $1 AND date = $2`,
        [u[0].wp_post_id, item.date]
      );
      const oldPrice = prev[0] ? Number(prev[0].price) : null;

      if (item.clear || item.price == null || Number(item.price) <= 0) {
        await query(`DELETE FROM unit_daily_prices WHERE wp_post_id = $1 AND date = $2`, [
          u[0].wp_post_id,
          item.date,
        ]);
        try {
          await query(
            `INSERT INTO price_change_log (unit_id, price_date, old_price, new_price, currency, source, reason, actor_id)
             VALUES ($1,$2,$3,NULL,COALESCE($4,'EGP'),$5,$6,$7)`,
            [
              u[0].id,
              item.date,
              oldPrice,
              prev[0]?.currency || 'EGP',
              item.source || 'manual-admin',
              item.reason || 'cleared',
              req.user.id,
            ]
          );
        } catch (_) {}
        continue;
      }
      await query(
        `INSERT INTO unit_daily_prices (wp_post_id, date, price, currency, source, updated_at)
         VALUES ($1,$2,$3,COALESCE($4,'EGP'),COALESCE($5,'manual-admin'),now())
         ON CONFLICT (wp_post_id, date) DO UPDATE SET
           price = EXCLUDED.price, currency = EXCLUDED.currency, source = EXCLUDED.source, updated_at = now()`,
        [u[0].wp_post_id, item.date, item.price, item.currency, item.source || 'manual-admin']
      );
      try {
        await query(
          `INSERT INTO price_change_log (unit_id, price_date, old_price, new_price, currency, source, reason, actor_id)
           VALUES ($1,$2,$3,$4,COALESCE($5,'EGP'),$6,$7,$8)`,
          [
            u[0].id,
            item.date,
            oldPrice,
            Number(item.price),
            item.currency || 'EGP',
            item.source || 'manual-admin',
            item.reason || 'manual update',
            req.user.id,
          ]
        );
      } catch (_) {}
    }
    await syncUnitListingStatus(req.params.unitId);
    await logAudit({
      userId: req.user.id,
      action: 'UPDATE_DAILY_PRICES',
      entityType: 'unit',
      entityId: req.params.unitId,
      details: { count: items.length },
    });
    res.json({ ok: true, count: items.length });
  } catch (e) {
    next(e);
  }
});


router.get('/exchange-rate/usd', async (req, res, next) => {
  try {
    const { getLiveUsdEgpRate } = require('../../lib/usdRate');
    res.json(await getLiveUsdEgpRate());
  } catch (e) {
    if (e.status === 503) return res.status(503).json({ error: e.message });
    next(e);
  }
});

router.get('/reservations', async (req, res, next) => {
  try {
    const scope = reservationScopeClause(req.user, 'r', 1);
    const { rows } = await query(
      `SELECT r.*,
              u.title AS unit_title,
              COALESCE(u.unit_number, u.title, 'Unit') AS unit_name,
              u.slug AS unit_slug,
              u.unit_number,
              u.compound AS project,
              u.utilities_cost AS unit_utilities_cost,
              u.commission_mode,
              u.company_commission_pct,
              u.company_commission_owner_pct,
              u.commission_tenant_pct,
              creator.full_name AS created_by_name,
              su.full_name AS sales_person_name,
              COALESCE(r.id_photo_urls, '{}'::text[]) AS id_photo_urls
       FROM reservations r
       LEFT JOIN units u ON u.id = r.unit_id
       LEFT JOIN bookings b ON b.id = r.booking_id
       LEFT JOIN staff_users creator ON creator.id = r.created_by
       LEFT JOIN staff_users su ON su.id = r.sales_person_id
       WHERE 1=1${scope.clause}
       ORDER BY r.created_at DESC NULLS LAST, r.id DESC
       LIMIT 5000`,
      scope.params
    );
    sendList(
      res,
      rows.map((r) => {
        const total = parseFloat(r.total_amount) || 0;
        const paid = parseFloat(r.amount_paid) || 0;
        const down = parseFloat(r.down_payment) || 0;
        const utilities =
          r.utilities_amount != null && r.utilities_amount !== ''
            ? parseFloat(r.utilities_amount) || 0
            : 0;
        const cancelled = String(r.status || '').toLowerCase() === 'cancelled';
        return {
          ...r,
          // Same reference the guest sees on the booking emails (SOUL-XXXXXXXX); null for manual reservations.
          reference: r.booking_id ? bookingReference(r.booking_id) : null,
          amount_to_pay: cancelled ? 0 : Math.max(0, Math.round((total - paid) * 100) / 100),
          utilities,
          sales_owner_label: r.is_owner_reservation
            ? 'Owner'
            : r.sales_person_name || r.sales_label || null,
        };
      })
    );
  } catch (e) {
    next(e);
  }
});

router.post(
  '/reservations',
  requireRoles(...RESERVATION_EDITOR_ROLES),
  upload.single('transfer_proof'),
  setCloudinaryFolder(FOLDER_PAYMENTS),
  attachCloudinaryUrls,
  async (req, res, next) => {
  try {
    const { reservationCurrencyFromBody, normalizeBankAccount } = require('../../lib/reservationCurrency');
    const cur = await reservationCurrencyFromBody(req.body);
    if (cur.error) return res.status(400).json({ error: cur.error });
    const b = cur.body;
    const isUsd = cur.currency === 'USD';
    const { getBlockedDates } = require('../../services/pricing');
    const { paymentStatusFrom } = require('../../lib/syncReservationPayment');
    const { isAdmin } = require('../../lib/reservationScope');

    const forceSelf = !isAdmin(req.user);
    const salesPersonId = forceSelf ? req.user.id : b.sales_person_id || req.user.id;
    await assertAssignableSalesPerson(req.user, salesPersonId);
    const checkIn = new Date(b.check_in);
    const checkOut = new Date(b.check_out);
    if (!b.unit_id || !b.check_in || !b.check_out || Number.isNaN(checkIn) || Number.isNaN(checkOut) || checkOut <= checkIn) {
      return res.status(400).json({ error: 'Unit, check-in, and check-out are required' });
    }
    const nights = Math.max(1, Math.round((checkOut - checkIn) / 86400000));
    const pricePerNight = parseFloat(b.price_per_night) || (nights > 0 ? (parseFloat(b.total_amount) || 0) / nights : 0);
    const utilitiesOverride = b.utilities_cost_override !== '' && b.utilities_cost_override != null
      ? parseFloat(b.utilities_cost_override)
      : null;
    const utilitiesAmountGiven = b.utilities_amount != null && b.utilities_amount !== '';
    const utilitiesCustom =
      utilitiesAmountGiven || (utilitiesOverride != null && !Number.isNaN(utilitiesOverride));
    let utilitiesAmount = utilitiesAmountGiven ? parseFloat(b.utilities_amount) || 0 : 0;
    let housekeepingFees = 0;
    let wpPostId = null;
    let unitRow = null;
    if (b.unit_id) {
      const { rows: units } = await query(
        `SELECT utilities_cost, property_type, wp_post_id, guests, has_nanny_room,
                min_nights, project, compound, area, beds,
                access_fee_per_adult_egp, access_fee_per_teen_egp, access_card_count_included,
                cleaning_fee_egp, security_deposit_egp, listing_type
         FROM units WHERE id = $1`,
        [b.unit_id]
      );
      unitRow = units[0] || null;
      const unitIsLongTerm = normalizeListingType(unitRow?.listing_type) === LONG_TERM;
      if (unitIsLongTerm && !canReserveLongTermUnits(req.user)) {
        return res.status(403).json({ error: LONG_TERM_RESERVATION_FORBIDDEN });
      }
      const unitMinNights = Number(unitRow?.min_nights) || 0;
      if (
        unitIsLongTerm &&
        unitMinNights > 1 &&
        nights < unitMinNights &&
        !truthyFlag(b.is_hold) &&
        !truthyFlag(b.is_owner_reservation)
      ) {
        return res.status(400).json({
          error: `This long-term unit requires a minimum stay of ${unitMinNights} nights`,
          min_nights: unitMinNights,
        });
      }
      // Optional on manual reservations: only what staff enter (no automatic unit fee).
      housekeepingFees = b.housekeeping_fees != null && b.housekeeping_fees !== ''
        ? Math.max(0, parseFloat(b.housekeeping_fees) || 0)
        : 0;
      wpPostId = unitRow?.wp_post_id || null;
      // PMS / reservation-team creates are not bound by guest project minimum stay.
      if (!utilitiesAmountGiven) {
        const costPerNight = utilitiesOverride != null && !Number.isNaN(utilitiesOverride)
          ? utilitiesOverride
          : parseFloat(unitRow?.utilities_cost) || 0;
        if (costPerNight > 0 && !truthyFlag(b.is_owner_reservation)) {
          utilitiesAmount = costPerNight * nights;
        }
      }
    }

    const isOwnerResEarly = truthyFlag(b.is_owner_reservation);
    {
      const { assertAboveMinimum } = require('../../lib/minNightlyPrice');
      try {
        await assertAboveMinimum({
          unitId: b.unit_id, pricePerNight, user: req.user, isOwnerStay: isOwnerResEarly, isHold: truthyFlag(b.is_hold),
        });
      } catch (err) {
        return res.status(err.status || 400).json({ error: err.message, code: err.code });
      }
    }
    const party = parsePartyCounts(b, { isOwner: isOwnerResEarly || truthyFlag(b.is_hold) });
    if (!truthyFlag(b.is_hold) && !isOwnerResEarly) {
      if (party.adults < 1) {
        return res.status(400).json({ error: 'At least one adult is required' });
      }
      
    }

    const { assertPeriodOpen } = require('../../lib/finance/periodLock');
    await assertPeriodOpen(b.check_in, 'This stay');

    let beachAccessFees =
      b.beach_access_fees !== undefined && b.beach_access_fees !== ''
        ? parseFloat(b.beach_access_fees) || 0
        : null;
    if (beachAccessFees == null) {
      if (isOwnerResEarly || truthyFlag(b.is_hold) || !unitRow) {
        beachAccessFees = 0;
      } else {
        beachAccessFees = (
          await computeBeachAccessFee(unitRow, {
            nights,
            adults: party.adults,
            teens: party.children,
          })
        ).fee;
      }
    }

    
    if (wpPostId) {
      const blocked = await getBlockedDates(wpPostId, b.check_in, b.check_out, {
        includeUnpriced: normalizeListingType(unitRow?.listing_type) !== LONG_TERM,
      });
      const blockedSet = new Set(blocked.map((x) => x.date));
      const start = new Date(`${b.check_in}T00:00:00`);
      const end = new Date(`${b.check_out}T00:00:00`);
      const conflicts = [];
      for (let d = new Date(start); d < end; d.setDate(d.getDate() + 1)) {
        const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        if (blockedSet.has(iso)) conflicts.push(iso);
      }
      if (conflicts.length) {
        return res.status(409).json({
          error: 'Selected dates include unavailable nights',
          conflicts: conflicts.slice(0, 12),
        });
      }
    }

    const brokerPerNight = parseFloat(b.broker_amount_per_night) || 0;
    const brokerTotal =
      parseFloat(b.broker_total) ||
      (brokerPerNight > 0 ? brokerPerNight * nights : 0);
    const ownerCollectedType = b.owner_collected_type || null;
    const ownerCollectedAmount =
      ownerCollectedType === 'full'
        ? parseFloat(b.total_amount) || 0
        : parseFloat(b.owner_collected_amount) || 0;

    const allowedMethods = new Set(['cash', 'instapay', 'bank_transfer', 'credit_card', 'online', 'paymob_card', 'other']);
    let paymentMethod = String(b.payment_method || '').toLowerCase() || null;
    if (paymentMethod && !allowedMethods.has(paymentMethod)) paymentMethod = null;
    
    if (paymentMethod && !['cash', 'instapay', 'other'].includes(paymentMethod) && !truthyFlag(b.is_owner_reservation) && !truthyFlag(b.is_hold)) {
      paymentMethod = 'cash';
    }
    if (isUsd && paymentMethod) paymentMethod = 'cash';
    const bankAccount = paymentMethod === 'instapay' ? normalizeBankAccount(b.bank_account) : null;
    if (
      paymentMethod === 'instapay' &&
      !bankAccount &&
      !truthyFlag(b.is_owner_reservation) &&
      !truthyFlag(b.is_hold)
    ) {
      return res.status(400).json({ error: 'Choose the ADIB or CIB account for InstaPay' });
    }
    const paymentMethodNote = String(b.payment_method_note || '').trim();
    if (paymentMethod === 'other' && !paymentMethodNote) {
      return res.status(400).json({ error: 'A comment is required when the payment method is Other' });
    }

    const downPayment = parseFloat(b.down_payment) || 0;
    const amountPaid = parseFloat(b.amount_paid) || downPayment || 0;
    const totalAmount = parseFloat(b.total_amount) || 0;
    let paymentStatus = b.payment_status || paymentStatusFrom(totalAmount, amountPaid);
    
    const isHold = truthyFlag(b.is_hold);
    const isOwnerBlock = truthyFlag(b.is_owner_reservation) && totalAmount === 0;
    let status = b.status || (isHold ? 'hold' : 'pending');
    if (isOwnerBlock) {
      status = b.status || 'confirmed';
      paymentStatus = 'paid';
    } else if (isHold) {
      paymentStatus = 'pending';
    } else {
      
      paymentStatus = amountPaid > 0 ? paymentStatusFrom(totalAmount, amountPaid) : 'pending';
      if (!b.status) status = 'pending';
    }

    const proofPath = req.file?.path || req.file?.secure_url || b.transfer_proof_path || null;
    const proofName = req.file?.originalname || b.transfer_proof_name || null;
    if (instapayProofMissing({ paymentMethod, isOwner: truthyFlag(b.is_owner_reservation), isHold, proofPath })) {
      return res.status(400).json({ error: 'Upload the InstaPay transfer proof' });
    }

    const beachAccessFeesFinal = Number(beachAccessFees) || 0;

    let holdExpiresAt = null;
    if (isHold) {
      const hours = Math.max(1, parseInt(b.hold_hours, 10) || 24);
      holdExpiresAt = new Date(Date.now() + hours * 3600000);
      status = 'pending';
    }

    const { rows } = await query(
      `INSERT INTO reservations (
         unit_id, guest_name, guest_email, guest_phone, guest_nationality,
         check_in, check_out, nights, total_amount, amount_paid, payment_status,
         booking_source, sales_person_id, is_owner_reservation, status, notes, created_by,
         booking_id, price_per_night, housekeeping_fees, insurance, down_payment,
         utilities_amount, utilities_cost_override,
         broker_name, broker_amount_per_night, broker_total,
         owner_collected_type, owner_collected_amount,
         payment_method, transfer_proof_path, transfer_proof_name,
         hold_expires_at, adults, children, nanny_count, sales_label,
         beach_access_fees, utilities_custom, currency, exchange_rate, bank_account
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,COALESCE($14,0),$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,
         $25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40,$41,$42
       )
       RETURNING *`,
      [
        b.unit_id,
        b.guest_name,
        b.guest_email || null,
        b.guest_phone || null,
        b.guest_nationality || null,
        b.check_in,
        b.check_out,
        nights,
        totalAmount,
        amountPaid,
        paymentStatus,
        normalizeBookingSource(b.booking_source, { hasBookingId: Boolean(b.booking_id) }),
        salesPersonId,
        truthyFlag(b.is_owner_reservation) ? 1 : 0,
        status,
        b.notes || null,
        req.user.id,
        b.booking_id || null,
        pricePerNight,
        housekeepingFees,
        parseFloat(b.insurance) || 0,
        downPayment,
        utilitiesAmount,
        utilitiesOverride,
        b.broker_name || null,
        brokerPerNight,
        brokerTotal,
        ownerCollectedType,
        ownerCollectedAmount,
        paymentMethod,
        proofPath,
        proofName,
        holdExpiresAt,
        party.adults,
        party.children,
        party.nanny_count,
        (() => {
          const { resolveSalesLabel } = require('../../lib/salesNameMatch');
          return resolveSalesLabel(b.sales_label || b.sales_owner || '');
        })(),
        beachAccessFeesFinal,
        utilitiesCustom,
        isUsd ? 'USD' : 'EGP',
        isUsd ? cur.rate : null,
        bankAccount,
      ]
    );

    const reservation = rows[0];
    const brokerPhone = String(b.broker_phone || '').trim() || null;
    if (reservation && (brokerPhone || paymentMethodNote)) {
      await query(
        `UPDATE reservations SET broker_phone = $2, payment_method_note = $3 WHERE id = $1`,
        [reservation.id, brokerPhone, paymentMethodNote || null]
      );
      reservation.broker_phone = brokerPhone;
      reservation.payment_method_note = paymentMethodNote || null;
    }

    try {
      const { canonicalOpsAgentFromLabel, matchOpsStaff } = require('../../lib/opsAgentAliases');
      let opsAssigneeId = null;
      if (req.user.role === 'operations') {
        opsAssigneeId = req.user.id;
      } else {
        const label = b.sales_label || b.sales_owner || '';
        const canonical = canonicalOpsAgentFromLabel(label);
        if (canonical) {
          const { rows: opsStaff } = await query(
            `SELECT id, full_name, role FROM staff_users
             WHERE is_active = 1 AND role IN ('operations', 'operations_supervisor')`
          );
          const hit = matchOpsStaff(canonical, opsStaff);
          if (hit) opsAssigneeId = hit.id;
        }
      }
      if (opsAssigneeId) {
        await query(
          `UPDATE reservations
           SET ops_assigned_to = $2,
               ops_assigned_at = now(),
               ops_assigned_by = $3,
               updated_at = now()
           WHERE id = $1`,
          [reservation.id, opsAssigneeId, req.user.id]
        );
        reservation.ops_assigned_to = opsAssigneeId;
      }
    } catch (err) {
      console.warn('[reservations] ops auto-assign failed', err.message);
    }

    // Optional 15% service (the checkbox), then the down payment as a payment finance checks.
    let serviceFees = 0;
    {
      const { applyServiceCharge, serviceChoice, syncDownPayment } = require('../../lib/reservationExtras');
      const service = await applyServiceCharge(reservation.id, serviceChoice(b) ?? false);
      serviceFees = Number(service?.service_fees) || 0;
      if (service) Object.assign(reservation, service);
      const synced = await syncDownPayment(reservation.id, req.user, { force: true });
      if (synced) Object.assign(reservation, synced);
    }

    // No "awaiting collection" placeholder payment: a payment row means money received.
    // What is still due is worked out from the bill on Outstanding and at the door.

    try {
      const { syncBlocksForReservation } = require('../../lib/reservationBlocks');
      await syncBlocksForReservation(reservation);
    } catch (err) {
      console.warn('[reservations] block sync failed', err.message);
    }

    await logAudit({
      userId: req.user.id,
      action: 'CREATE_RESERVATION',
      entityType: 'reservation',
      entityId: reservation.id,
      details: {
        unit_id: b.unit_id,
        guest_name: reservation.guest_name || b.guest_name || null,
        check_in: b.check_in,
        check_out: b.check_out,
        payment_method: paymentMethod,
        status: reservation.status || null,
      },
    });
    try {
      const { notifyManualReservationCreated } = require('../../services/pmsNotifications');
      await notifyManualReservationCreated(reservation, req.user);
      await require('../../services/pmsNotifications').notifyOpsShortNotice('created', reservation, null, req.user);
    } catch (_) {}
    res.status(201).json(reservation);
  } catch (e) {
    next(e);
  }
});

function truthyFlag(v) {
  return v === true || v === 1 || v === '1' || v === 'true' || v === 'on';
}

/** After an edit: recalculate the service charge and keep the down payment's payment in step. */
async function applyReservationExtrasAfterEdit(req, row, before, body) {
  const { applyServiceCharge, serviceChoice, syncDownPayment } = require('../../lib/reservationExtras');
  const service = await applyServiceCharge(row.id, serviceChoice(body));
  if (service) Object.assign(row, service);
  const synced = await syncDownPayment(row.id, req.user, { previous: before?.down_payment });
  if (synced) Object.assign(row, synced);
}

router.patch(
  '/reservations/:id',
  requireRoles(...RESERVATION_EDITOR_ROLES),
  async (req, res, next) => {

  try {
    const existing = await loadReservationAccess(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Not found' });
    await assertReservationOwned(req.user, existing);
    const { assertPeriodOpen } = require('../../lib/finance/periodLock');
    await assertPeriodOpen(existing.check_in, 'This stay');
    if (req.body?.check_in) await assertPeriodOpen(req.body.check_in, 'The new check-in');

    const { reservationCurrencyFromBody, applyReservationCurrency } = require('../../lib/reservationCurrency');
    const cur = await reservationCurrencyFromBody(req.body, { reservationId: req.params.id });
    if (cur.error) return res.status(400).json({ error: cur.error });
    const b = cur.body;
    if (await blocksLongTermReservation(req.user, [existing.unit_id, b.unit_id])) {
      return res.status(403).json({ error: LONG_TERM_RESERVATION_FORBIDDEN });
    }
    if (!isAdmin(req.user)) delete b.sales_person_id;
    const checkIn = b.check_in || existing.check_in;
    const checkOut = b.check_out || existing.check_out;
    const ci = new Date(checkIn);
    const co = new Date(checkOut);
    const nights = Math.max(1, Math.round((co - ci) / 86400000));
    const brokerPerNight =
      b.broker_amount_per_night !== undefined
        ? parseFloat(b.broker_amount_per_night) || 0
        : parseFloat(existing.broker_amount_per_night) || 0;
    const brokerTotal =
      b.broker_total !== undefined
        ? parseFloat(b.broker_total) || 0
        : brokerPerNight * nights;

    if ((b.price_per_night != null && b.price_per_night !== '') || (b.unit_id && b.unit_id !== existing.unit_id)) {
      const { assertAboveMinimum } = require('../../lib/minNightlyPrice');
      const { rows: cur } = await query(`SELECT price_per_night, is_owner_reservation, status FROM reservations WHERE id = $1`, [req.params.id]);
      try {
        await assertAboveMinimum({
          unitId: b.unit_id || existing.unit_id,
          pricePerNight: b.price_per_night != null && b.price_per_night !== '' ? parseFloat(b.price_per_night) : cur[0]?.price_per_night,
          user: req.user,
          isOwnerStay: b.is_owner_reservation !== undefined ? truthyFlag(b.is_owner_reservation) : Number(cur[0]?.is_owner_reservation) === 1,
          isHold: (b.status || cur[0]?.status) === 'hold',
        });
      } catch (err) {
        return res.status(err.status || 400).json({ error: err.message, code: err.code });
      }
    }

    // Full row before the edit, so the audit log can show what changed.
    const { rows: beforeRows } = await query(`SELECT * FROM reservations WHERE id = $1`, [req.params.id]);

    const { rows } = await query(
      `UPDATE reservations SET
         status = COALESCE($1, status),
         payment_status = COALESCE($2, payment_status),
         amount_paid = COALESCE($3, amount_paid),
         notes = COALESCE($4, notes),
         guest_name = COALESCE($5, guest_name),
         guest_email = COALESCE($6, guest_email),
         guest_phone = COALESCE($7, guest_phone),
         guest_nationality = COALESCE($8, guest_nationality),
         check_in = COALESCE($9, check_in),
         check_out = COALESCE($10, check_out),
         nights = COALESCE($11, nights),
         total_amount = COALESCE($12, total_amount),
         price_per_night = COALESCE($13, price_per_night),
         booking_source = COALESCE($14, booking_source),
         sales_person_id = COALESCE($15, sales_person_id),
         is_owner_reservation = COALESCE($16, is_owner_reservation),
         housekeeping_fees = COALESCE($17, housekeeping_fees),
         insurance = COALESCE($18, insurance),
         down_payment = COALESCE($19, down_payment),
         utilities_amount = COALESCE($20, utilities_amount),
         utilities_cost_override = COALESCE($21, utilities_cost_override),
         broker_name = COALESCE($22, broker_name),
         broker_amount_per_night = COALESCE($23, broker_amount_per_night),
         broker_total = COALESCE($24, broker_total),
         owner_collected_type = COALESCE($25, owner_collected_type),
         owner_collected_amount = COALESCE($26, owner_collected_amount),
         payment_method = COALESCE($27, payment_method),
         unit_id = COALESCE($28, unit_id),
         hold_expires_at = CASE
           WHEN $29::int = 0 THEN NULL
           WHEN $29::int = 1 THEN COALESCE(hold_expires_at, now() + interval '24 hours')
           ELSE hold_expires_at
         END,
         adults = COALESCE($30, adults),
         children = COALESCE($31, children),
         nanny_count = COALESCE($32, nanny_count),
         beach_access_fees = COALESCE($33, beach_access_fees),
         utilities_custom = CASE WHEN $35::boolean THEN true ELSE utilities_custom END,
         updated_at = now()
       WHERE id = $34 RETURNING *`,
      [
        b.status ?? null,
        b.payment_status ?? null,
        b.amount_paid != null && b.amount_paid !== '' ? parseFloat(b.amount_paid) : null,
        b.notes ?? null,
        b.guest_name ?? null,
        b.guest_email ?? null,
        b.guest_phone ?? null,
        b.guest_nationality ?? null,
        b.check_in ?? null,
        b.check_out ?? null,
        b.check_in || b.check_out ? nights : null,
        b.total_amount != null && b.total_amount !== '' ? parseFloat(b.total_amount) : null,
        b.price_per_night != null && b.price_per_night !== '' ? parseFloat(b.price_per_night) : null,
        b.booking_source !== undefined && b.booking_source !== null
          ? normalizeBookingSource(b.booking_source, { hasBookingId: Boolean(b.booking_id || existing.booking_id) })
          : null,
        b.sales_person_id || null,
        b.is_owner_reservation !== undefined ? (truthyFlag(b.is_owner_reservation) ? 1 : 0) : null,
        b.housekeeping_fees != null && b.housekeeping_fees !== '' ? parseFloat(b.housekeeping_fees) : null,
        b.insurance != null && b.insurance !== '' ? parseFloat(b.insurance) : null,
        b.down_payment != null && b.down_payment !== '' ? parseFloat(b.down_payment) : null,
        b.utilities_amount != null && b.utilities_amount !== '' ? parseFloat(b.utilities_amount) : null,
        b.utilities_cost_override !== undefined
          ? (b.utilities_cost_override === '' || b.utilities_cost_override == null
              ? null
              : parseFloat(b.utilities_cost_override))
          : null,
        b.broker_name ?? null,
        b.broker_amount_per_night !== undefined ? brokerPerNight : null,
        b.broker_amount_per_night !== undefined || b.broker_total !== undefined ? brokerTotal : null,
        b.owner_collected_type !== undefined ? (b.owner_collected_type || null) : null,
        b.owner_collected_amount !== undefined ? parseFloat(b.owner_collected_amount) || 0 : null,
        b.payment_method ?? null,
        b.unit_id ?? null,
        b.is_hold !== undefined ? (truthyFlag(b.is_hold) ? 1 : 0) : null,
        b.adults != null && b.adults !== '' ? Math.max(0, parseInt(b.adults, 10) || 0) : null,
        b.children != null && b.children !== '' ? Math.max(0, parseInt(b.children, 10) || 0) : null,
        b.nanny_count != null && b.nanny_count !== ''
          ? Math.max(0, parseInt(b.nanny_count, 10) || 0)
          : null,
        b.beach_access_fees != null && b.beach_access_fees !== ''
          ? parseFloat(b.beach_access_fees) || 0
          : null,
        req.params.id,
        b.utilities_amount != null && b.utilities_amount !== '',
      ]
    );
    if (b.broker_phone !== undefined && rows[0]) {
      const { rows: bp } = await query(
        `UPDATE reservations SET broker_phone = $2 WHERE id = $1 RETURNING broker_phone`,
        [req.params.id, String(b.broker_phone || '').trim() || null]
      );
      rows[0].broker_phone = bp[0]?.broker_phone ?? null;
    }
    if (rows[0]) {
      const money = await applyReservationCurrency(query, req.params.id, cur, b);
      if (money) Object.assign(rows[0], money);
      await applyReservationExtrasAfterEdit(req, rows[0], beforeRows[0], b);
    }
    try {
      const { resyncReservationBlocks } = require('../../lib/reservationBlocks');
      await resyncReservationBlocks(existing, rows[0]);
    } catch (err) {
      console.warn('[reservations] block resync failed', err.message);
    }
    if (rows[0]) await require('../../services/pmsNotifications').notifyOpsShortNotice('changed', rows[0], existing, req.user);
    await logAudit({
      userId: req.user.id,
      action: 'UPDATE_RESERVATION',
      entityType: 'reservation',
      entityId: rows[0]?.id || req.params.id,
      details: {
        guest_name: rows[0]?.guest_name || existing.guest_name || null,
        unit_id: rows[0]?.unit_id || existing.unit_id || null,
        check_in: rows[0]?.check_in || existing.check_in || null,
        check_out: rows[0]?.check_out || existing.check_out || null,
        status: rows[0]?.status || existing.status || null,
        changes: diffChanges(beforeRows[0], rows[0]),
      },
    });
    res.json(rows[0]);
  } catch (e) {
    next(e);
  }
});


router.post(
  '/reservations/:id/id-documents',
  requireRoles(...RESERVATION_EDITOR_ROLES),
  upload.array('id_photos', 10),
  setCloudinaryFolder(FOLDER_ID_DOCS),
  attachCloudinaryUrls,
  async (req, res, next) => {
    try {
      const existing = await loadReservationAccess(req.params.id);
      if (!existing) return res.status(404).json({ error: 'Not found' });
      await assertReservationOwned(req.user, existing);

      const urls = (req.files || [])
        .map((f) => f.path || f.secure_url)
        .filter(Boolean);
      if (!urls.length) {
        return res.status(400).json({ error: 'Upload at least one ID document (image or PDF)' });
      }

    const { rows } = await query(
        `UPDATE reservations SET
           id_photo_urls = COALESCE(id_photo_urls, '{}'::text[]) || $1::text[],
           updated_at = now()
         WHERE id = $2
         RETURNING id, id_photo_urls`,
        [urls, req.params.id]
      );
      await logAudit({
        userId: req.user.id,
        action: 'UPLOAD_RESERVATION_ID',
        entityType: 'reservation',
        entityId: req.params.id,
        details: { count: urls.length, guest_name: existing.guest_name || null },
      });
      res.json(rows[0]);
    } catch (e) {
      next(e);
    }
  }
);


router.delete(
  '/reservations/:id/id-documents',
  requireRoles(...RESERVATION_EDITOR_ROLES),
  async (req, res, next) => {
    try {
      const existing = await loadReservationAccess(req.params.id);
      if (!existing) return res.status(404).json({ error: 'Not found' });
      await assertReservationOwned(req.user, existing);

      const url = String(req.body?.url || req.query?.url || '').trim();
      if (!url) return res.status(400).json({ error: 'url is required' });

      const { rows } = await query(
        `UPDATE reservations SET
           id_photo_urls = array_remove(COALESCE(id_photo_urls, '{}'::text[]), $1),
           updated_at = now()
         WHERE id = $2
         RETURNING id, id_photo_urls`,
        [url, req.params.id]
      );
      await logAudit({
        userId: req.user.id,
        action: 'REMOVE_RESERVATION_ID',
        entityType: 'reservation',
        entityId: req.params.id,
        details: { guest_name: existing.guest_name || null },
      });
      res.json(rows[0]);
    } catch (e) {
      next(e);
    }
  }
);

router.post(
  '/reservations/:id/transfer/preview',
  requireRoles(...RESERVATION_EDITOR_ROLES),
  async (req, res, next) => {
    try {
      const existing = await loadReservationAccess(req.params.id);
      if (!existing) return res.status(404).json({ error: 'Not found' });
      await assertReservationOwned(req.user, existing);
      if (await blocksLongTermReservation(req.user, [req.body?.unit_id])) {
        return res.status(403).json({ error: LONG_TERM_RESERVATION_FORBIDDEN });
      }
      const { previewTransfer } = require('../../lib/transferReservation');
      const preview = await previewTransfer(req.params.id, req.body || {});
      res.json(preview);
    } catch (e) {
      next(e);
    }
  }
);

router.post(
  '/reservations/:id/transfer',
  requireRoles(...RESERVATION_EDITOR_ROLES),
  async (req, res, next) => {
    try {
      const existing = await loadReservationAccess(req.params.id);
      if (!existing) return res.status(404).json({ error: 'Not found' });
      await assertReservationOwned(req.user, existing);
      if (await blocksLongTermReservation(req.user, [req.body?.unit_id])) {
        return res.status(403).json({ error: LONG_TERM_RESERVATION_FORBIDDEN });
      }
      const { executeTransfer } = require('../../lib/transferReservation');
      const result = await executeTransfer(req.params.id, req.body || {}, req.user);
      res.status(201).json(result);
    } catch (e) {
      next(e);
    }
  }
);

router.delete(
  '/reservations/:id',
  requireRoles(
    'reservations_manager',
    'reservations_manual',
    'reservations_web',
    'reservations',
    'operations',
    'operations_supervisor',
    'admin'
  ),
  async (req, res, next) => {

  try {
    const id = req.params.id;
    const existing = await loadReservationAccess(id);
    if (!existing) return res.status(404).json({ error: 'Reservation not found' });
    await assertReservationOwned(req.user, existing);
    // Reservations are never deleted: cancel them, and any refund goes to the financial system for approval.
    if (String(existing.status) !== 'cancelled') {
      const { applyCancellation } = require('../../lib/finance/applyCancellation');
      const updated = await applyCancellation({ reservationId: id, user: req.user, body: req.body || {} });
      return res.json(updated);
    }
    return res.status(409).json({ error: 'Reservations can’t be deleted. This one is already cancelled.' });
  } catch (e) {
    next(e);
  }
});

router.post(
  '/reservations/:id/cancel-request',
  requireRoles(...RESERVATION_EDITOR_ROLES),
  async (req, res, next) => {

  try {
    const existing = await loadReservationAccess(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Not found' });
    await assertReservationOwned(req.user, existing);

    const { applyCancellation } = require('../../lib/finance/applyCancellation');
    const updated = await applyCancellation({
      reservationId: req.params.id,
      user: req.user,
      body: req.body || {},
    });
    res.json(updated);
  } catch (e) {
    next(e);
  }
});

router.post('/reservations/:id/reject-cancel', requireRoles('admin'), async (req, res, next) => {
  try {
    const { rows } = await query(
      `UPDATE reservations SET
         status = 'confirmed',
         updated_at = now()
       WHERE id = $1
       RETURNING *`,
      [req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Not found' });

    
    if (rows[0].booking_id) {
      await query(
        `UPDATE bookings SET
           status = 'confirmed',
           hold_expires_at = NULL,
           cancellation_reason = NULL
         WHERE id = $1 AND status = 'cancelled'`,
        [rows[0].booking_id]
      );
    }

    try {
      const { syncBlocksForReservation } = require('../../lib/reservationBlocks');
      await syncBlocksForReservation(rows[0]);
    } catch (err) {
      console.warn('[reservations] block sync on reject-cancel failed', err.message);
    }

    res.json(rows[0]);
  } catch (e) {
    next(e);
  }
});

/** Everyone sees every booked night; guest and money details stay with whoever may open the reservation. */
function maskOutOfScopeScheduleRow(row) {
  const { in_scope: inScope, ...rest } = row;
  if (inScope !== false) return rest;
  return {
    ...rest,
    guest_name: rest.is_owner_reservation ? 'Owner stay' : 'Reserved',
    guest_email: null,
    guest_phone: null,
    guest_nationality: null,
    notes: null,
    booking_id: null,
    total_amount: rest.is_owner_reservation && Number(rest.total_amount) === 0 ? 0 : null,
    amount_paid: null,
    payment_status: null,
    restricted: true,
  };
}

router.get('/reservations/schedule', async (req, res, next) => {
  try {
    const from =
      req.query.from_date ||
      req.query.from ||
      new Date().toISOString().slice(0, 10);
    const to =
      req.query.to_date ||
      req.query.to ||
      new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    const { bedrooms, project } = req.query;

    const unitWhere = [
      `COALESCE(status, 'draft') NOT IN ('archived', 'cancelled', 'delisted')`,
    ];
    const unitParams = [];
    let i = 1;
    if (req.query.listing_type && String(req.query.listing_type).toLowerCase() !== 'all') {
      unitWhere.push(`COALESCE(listing_type, 'rent') = $${i++}`);
      unitParams.push(normalizeListingType(req.query.listing_type));
    }
    if (bedrooms !== undefined && bedrooms !== '') {
      unitWhere.push(`beds = $${i++}`);
      unitParams.push(Number(bedrooms));
    }
    if (project) {
      unitWhere.push(`(project ILIKE $${i} OR compound ILIKE $${i})`);
      unitParams.push(project);
      i++;
    }

    const { rows: unitRows } = await query(
      `SELECT id, slug, title, status, ops_status, compound, project, area, beds, baths, guests,
              size_m2, floor, view, property_type, wp_post_id, cover_url, unit_number,
              internal_code, price_fallback, other_details, min_nights, has_nanny_room,
              listing_type, price_monthly_egp
       FROM units
       WHERE ${unitWhere.join(' AND ')}
       ORDER BY COALESCE(project, compound), title`,
      unitParams
    );
    const units = await enrichUnitsWithBeachPolicy(unitRows.map(mapUnitRow));
    const unitIds = units.map((u) => u.id);
    if (unitIds.length === 0) return res.json({ units: [], reservations: [] });

    const scope = reservationScopeClause(req.user, 'r', 4);
    const { rows: reservations } = await query(
      `SELECT r.id, r.unit_id, r.guest_name, r.guest_email, r.guest_phone, r.guest_nationality,
              r.check_in::text AS check_in, r.check_out::text AS check_out, r.nights,
              r.total_amount, r.amount_paid, r.payment_status, r.booking_source,
              r.sales_person_id, r.is_owner_reservation, r.status, r.notes, r.booking_id,
              r.hold_expires_at, r.created_by, r.created_at,
              CASE
                WHEN r.hold_expires_at IS NOT NULL AND r.hold_expires_at > now()
                     AND r.status IN ('pending', 'hold') THEN 1
                ELSE 0
              END AS is_hold,
              r.hold_expires_at AS hold_until,
              sp.full_name AS sales_person_name,
              u.title AS unit_title,
              u.unit_number,
              r.sales_label,
              'pms' AS source,
              (TRUE${scope.clause}) AS in_scope
       FROM reservations r
       LEFT JOIN units u ON u.id = r.unit_id
       LEFT JOIN staff_users sp ON sp.id = r.sales_person_id
       WHERE r.check_in < $1::date
         AND r.check_out > $2::date
         AND r.unit_id = ANY($3::uuid[])
         AND r.status IS DISTINCT FROM 'cancelled'
       ORDER BY r.check_in`,
      [to, from, unitIds, ...scope.params]
    );

    
    const bookingScope = bookingAssigneeClause(req.user, 'b', 4);
    const { rows: webBookings } = await query(
      `SELECT b.id, COALESCE(b.unit_id, u.id) AS unit_id,
              COALESCE(NULLIF(b.guest_name, ''), 'Website guest') AS guest_name,
              b.guest_email, b.guest_phone,
              b.checkin::text AS check_in, b.checkout::text AS check_out,
              GREATEST(1, (b.checkout - b.checkin)) AS nights,
              COALESCE(b.total_egp, 0) AS total_amount,
              0 AS amount_paid,
              b.payment_status, b.status,
              CASE WHEN b.status IN ('pending', 'held') THEN 1 ELSE 0 END AS is_hold,
              b.hold_expires_at AS hold_until,
              u.title AS unit_title,
              'website' AS source,
              (TRUE${bookingScope.clause}) AS in_scope
       FROM bookings b
       LEFT JOIN units u ON u.id = b.unit_id OR (b.unit_id IS NULL AND u.wp_post_id = b.listing_wp_id)
       WHERE b.status IN ('confirmed', 'pending', 'held')
         AND (b.hold_expires_at IS NULL OR b.hold_expires_at > now())
         AND (b.status = 'confirmed' OR b.dates_released_at IS NULL)
         AND b.checkin < $1::date
         AND b.checkout > $2::date
         AND COALESCE(b.unit_id, u.id) = ANY($3::uuid[])
         AND NOT EXISTS (
           SELECT 1 FROM reservations r
           WHERE r.booking_id = b.id AND r.status <> 'cancelled'
         )
       ORDER BY b.checkin`,
      [to, from, unitIds, ...bookingScope.params]
    ).catch(() => ({ rows: [] }));

    const seen = new Set(reservations.map((r) => `${r.unit_id}:${r.check_in}:${r.check_out}:${r.guest_name}`));
    for (const b of webBookings) {
      const key = `${b.unit_id}:${b.check_in}:${b.check_out}:${b.guest_name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      reservations.push({
        ...b,
        id: `web-${b.id}`,
        is_owner_reservation: 0,
        sales_person_name: null,
        booking_source: 'Website',
      });
    }

    res.json({ units, reservations: reservations.map(maskOutOfScopeScheduleRow) });
  } catch (e) {
    next(e);
  }
});

router.patch(
  '/reservations/:id/or-checklist',
  requireRoles('owners_relations', 'admin', 'unit_acquisition_manager'),
  async (req, res, next) => {
    try {
      if (!/^\d+$/.test(String(req.params.id))) {
        return res.status(404).json({ error: 'Not found' });
      }
      const id = Number(req.params.id);
      const { rows: existing } = await query(`SELECT id FROM reservations WHERE id = $1`, [id]);
      if (!existing[0]) return res.status(404).json({ error: 'Not found' });

      const fields = [];
      const params = [];
      const map = {
        or_notified_owner: 'or_notified_owner',
        or_ids_collected: 'or_ids_collected',
        or_permissions_done: 'or_permissions_done',
        notified_owner: 'or_notified_owner',
        ids_collected: 'or_ids_collected',
        permissions_done: 'or_permissions_done',
      };
      for (const [key, column] of Object.entries(map)) {
        if (req.body?.[key] === undefined) continue;
        if (fields.some((f) => f.startsWith(`${column} =`))) continue;
        params.push(Boolean(req.body[key]));
        fields.push(`${column} = $${params.length}`);
      }
      if (!fields.length) {
        return res.status(400).json({ error: 'No checklist fields provided' });
      }
      params.push(id);
      const { rows } = await query(
        `UPDATE reservations
         SET ${fields.join(', ')}, updated_at = now()
         WHERE id = $${params.length}
         RETURNING id, or_notified_owner, or_ids_collected, or_permissions_done`,
        params
      );
      res.json(rows[0]);
    } catch (e) {
      next(e);
    }
  }
);

router.get('/reservations/:id', async (req, res, next) => {
  try {
    if (!/^\d+$/.test(String(req.params.id))) {
      return res.status(404).json({ error: 'Reservation not found' });
    }
    const existing = await loadReservationAccess(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Reservation not found' });
    await assertReservationOwned(req.user, existing);

    const { rows } = await query(
      `SELECT r.*,
              COALESCE(u.unit_number, u.title, 'Unit') AS unit_name,
              u.title AS unit_title,
              u.slug AS unit_slug,
              u.unit_number,
              u.compound AS project,
              u.utilities_cost AS unit_utilities_cost,
              u.commission_mode,
              u.company_commission_pct,
              u.company_commission_owner_pct,
              u.commission_tenant_pct,
              u.has_nanny_room,
              u.guests AS unit_guests,
              su.full_name AS sales_person_name,
              creator.full_name AS created_by_name,
              b.notes AS booking_notes,
              COALESCE(r.id_photo_urls, '{}'::text[]) AS id_photo_urls
       FROM reservations r
       LEFT JOIN units u ON u.id = r.unit_id
       LEFT JOIN bookings b ON b.id = r.booking_id
       LEFT JOIN staff_users su ON su.id = r.sales_person_id
       LEFT JOIN staff_users creator ON creator.id = r.created_by
       WHERE r.id = $1`,
      [req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Reservation not found' });

    const row = rows[0];
    let accepted_by_name = null;
    let accepted_at = null;
    let rejected_by_name = null;
    let rejected_at = null;
    let reject_reason = null;
    try {
      const meta = typeof row.booking_notes === 'string' ? JSON.parse(row.booking_notes) : row.booking_notes;
      if (meta && typeof meta === 'object') {
        accepted_by_name = meta.accepted_by_name || null;
        accepted_at = meta.accepted_at || null;
        rejected_by_name = meta.rejected_by_name || null;
        rejected_at = meta.rejected_at || null;
        reject_reason = meta.reject_reason || meta.reason || null;
        if (meta.accepted_by && !accepted_by_name) {
          const { rows: acc } = await query(
            `SELECT full_name FROM staff_users WHERE id = $1`,
            [meta.accepted_by]
          );
          accepted_by_name = acc[0]?.full_name || null;
        }
        if (meta.rejected_by && !rejected_by_name) {
          const { rows: rej } = await query(
            `SELECT full_name FROM staff_users WHERE id = $1`,
            [meta.rejected_by]
          );
          rejected_by_name = rej[0]?.full_name || null;
        }
      }
    } catch (_) {}

    const { rows: payments } = await query(
      `SELECT * FROM payments
       WHERE reservation_id = $1 OR ($2::uuid IS NOT NULL AND booking_id = $2)
       ORDER BY payment_date DESC NULLS LAST, created_at DESC`,
      [req.params.id, row.booking_id || null]
    );

    let commissions = [];
    try {
      const { rows: commissionRows } = await query(
        `SELECT c.*, su.full_name
         FROM commissions c
         LEFT JOIN staff_users su ON su.id = c.user_id
         WHERE c.reservation_id = $1
         ORDER BY c.id`,
        [req.params.id]
      );
      commissions = commissionRows;
    } catch (_) {
      commissions = [];
    }

    const total = parseFloat(row.total_amount) || 0;
    const paid = parseFloat(row.amount_paid) || 0;

    res.json({
      ...row,
      reference: row.booking_id ? bookingReference(row.booking_id) : null,
      amount_to_pay: Math.max(0, Math.round((total - paid) * 100) / 100),
      sales_owner_label: row.is_owner_reservation
        ? 'Owner'
        : row.sales_person_name || row.sales_label || null,
      accepted_by_name,
      accepted_at,
      rejected_by_name,
      rejected_at,
      reject_reason,
      payments,
      commissions,
    });
  } catch (e) {
    next(e);
  }
});


router.get('/payments', requireRoles('admin'), async (req, res, next) => {
  try {
    const from = clampFromDate(req.query.from_date);
    const to = req.query.to_date || null;
    const params = [from];
    let where = `COALESCE(payment_date, created_at::date) >= $1::date`;
    if (to) {
      params.push(to);
      where += ` AND COALESCE(payment_date, created_at::date) <= $${params.length}::date`;
    }
    const { rows } = await query(
      `SELECT * FROM payments WHERE ${where} ORDER BY payment_date DESC NULLS LAST, created_at DESC LIMIT 200`,
      params
    );
    sendList(res, rows);
  } catch (e) {
    next(e);
  }
});

router.post(
  '/payments',
  requireRoles('admin', 'reservations', 'reservations_manual', 'reservations_web', 'reservations_manager'),
  upload.single('document'),
  setCloudinaryFolder(FOLDER_PAYMENTS),
  attachCloudinaryUrls,
  async (req, res, next) => {
  try {
    const b = req.body;
    const doc = req.file?.path || req.file?.secure_url || null;
    let method = String(b.payment_method || 'cash').toLowerCase();
    if (b.reservation_id) {
      const existingReservation = await loadReservationAccess(b.reservation_id);
      if (!existingReservation) return res.status(404).json({ error: 'Reservation not found' });
      await assertReservationOwned(req.user, existingReservation);
    }
    const { normalizeIdempotencyKey, assertCollectionAmount } = require('../../lib/finance/paymentInput');
    const idempotencyKey = normalizeIdempotencyKey(req.get('Idempotency-Key'));
    if (idempotencyKey) {
      const { rows: prior } = await query(
        `SELECT * FROM payments WHERE idempotency_key = $1`,
        [idempotencyKey]
      );
      if (prior[0]) return res.json(prior[0]);
    }
    const { todayCairo, isoDateOr } = require('../../lib/dates');
    const { assertPeriodOpen } = require('../../lib/finance/periodLock');
    await assertPeriodOpen(isoDateOr(b.payment_date, todayCairo()), 'This payment date');
    try {
      assertCollectionAmount(b.amount);
    } catch (err) {
      return res.status(err.status || 400).json({ error: err.message });
    }
    const { syncReservationPaymentStatus } = require('../../lib/syncReservationPayment');
    const { normalizeBankAccount } = require('../../lib/reservationCurrency');
    let amount = b.amount;
    if (b.reservation_id) {
      const { rows: curRows } = await query(
        'SELECT currency, exchange_rate FROM reservations WHERE id = $1',
        [b.reservation_id]
      );
      const resCur = curRows[0];
      if (String(resCur?.currency || '').toUpperCase() === 'USD') {
        method = 'cash';
        const rate = Number(resCur.exchange_rate) || 0;
        if (String(b.amount_currency || '').toUpperCase() === 'USD') {
          if (!(rate > 0)) return res.status(400).json({ error: 'This USD reservation has no exchange rate' });
          amount = Math.round((Number(b.amount) || 0) * rate * 100) / 100;
        }
      }
    }
    const isBankMethod = method === 'instapay' || method === 'bank_transfer';
    const bankAccount = isBankMethod ? normalizeBankAccount(b.bank_account) : null;
    if (method === 'instapay' && !bankAccount) {
      return res.status(400).json({ error: 'Choose the ADIB or CIB account for InstaPay' });
    }

    const autoApprove = ['admin', 'finance', 'finance_manager'].includes(req.user.role);
    const { rows } = await query(
      `INSERT INTO payments (
         reservation_id, booking_id, amount, payment_date, payment_method,
         reference_number, notes, document_path, document_name, created_by, status,
         is_approved, approved_by, approved_at, paid_at, bank_account, kind, idempotency_key
       ) VALUES (
         $1,$2,$3,COALESCE($4,CURRENT_DATE),$5,$6,$7,$8,$9,$10,
         $11, $12, $13, $14, $15, $16, 'collection', $17
       )
       RETURNING *`,
      [
        b.reservation_id || null,
        b.booking_id || null,
        amount,
        b.payment_date,
        method,
        b.reference_number,
        b.notes,
        doc,
        req.file?.originalname || null,
        req.user.id,
        autoApprove ? 'successful' : 'pending',
        autoApprove ? 1 : 0,
        autoApprove ? req.user.id : null,
        autoApprove ? new Date() : null,
        autoApprove ? new Date() : null,
        bankAccount,
        idempotencyKey || null,
      ]
    );

    if (b.reservation_id) {
      if (autoApprove) {
        await query(
          `UPDATE payments SET status = 'cancelled'
           WHERE reservation_id = $1
             AND status = 'pending'
             AND notes = 'Awaiting collection (manual reservation)'
             AND id <> $2`,
          [b.reservation_id, rows[0].id]
        );
      }
      await syncReservationPaymentStatus(b.reservation_id);
      if (!autoApprove) {
        try {
          const { rows: resRows } = await query(`SELECT * FROM reservations WHERE id = $1`, [
            b.reservation_id,
          ]);
          const { notifyPaymentRecorded } = require('../../services/pmsNotifications');
          await notifyPaymentRecorded(rows[0], resRows[0], req.user);
        } catch (_) {}
      }
    }

    await logAudit({
      userId: req.user.id,
      action: 'RECORD_PAYMENT',
      entityType: 'payment',
      entityId: rows[0].id,
      details: {
        before: null,
        after: {
          amount: rows[0].amount,
          payment_method: rows[0].payment_method || method || null,
          status: rows[0].status || null,
          kind: rows[0].kind || 'collection',
        },
        reservation_id: b.reservation_id || null,
      },
    });

    res.status(201).json(rows[0]);
  } catch (e) {
    next(e);
  }
});

async function approvePaymentHandler(req, res, next) {
  try {
    const { syncReservationPaymentStatus } = require('../../lib/syncReservationPayment');
    const { rows } = await query(
      `UPDATE payments SET is_approved = 1, approved_by = $1, approved_at = now(),
         status = 'successful', paid_at = COALESCE(paid_at, now())
       WHERE id = $2 RETURNING *`,
      [req.user.id, req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Not found' });
    if (rows[0].reservation_id) {
      await query(
        `UPDATE payments SET status = 'cancelled'
         WHERE reservation_id = $1
           AND status = 'pending'
           AND notes = 'Awaiting collection (manual reservation)'
           AND id <> $2`,
        [rows[0].reservation_id, rows[0].id]
      );
      await syncReservationPaymentStatus(rows[0].reservation_id);
    }
    require('../../services/guestNotifications').paymentApproved(rows[0]);
    await logAudit({
      userId: req.user.id,
      action: 'APPROVE_PAYMENT',
      entityType: 'payment',
      entityId: req.params.id,
    });
    res.json(rows[0]);
  } catch (e) {
    next(e);
  }
}

router.post('/payments/:id/approve', requireRoles('admin', 'finance', 'finance_manager'), approvePaymentHandler);
router.put('/payments/:id/approve', requireRoles('admin', 'finance', 'finance_manager'), approvePaymentHandler);


const EXPENSE_CATEGORIES = new Set([
  'marketing',
  'salary',
  'housekeeping_cost',
  'utilities_cost',
  'other',
]);

function normalizeExpenseCategory(raw, fallback = 'other') {
  const cat = String(raw || fallback).toLowerCase();
  return EXPENSE_CATEGORIES.has(cat) ? cat : fallback;
}

router.get('/expenses', requireRoles('finance', 'finance_manager'), async (req, res, next) => {
  try {
    const from = clampFromDate(req.query.from_date);
    const to = req.query.to_date || null;
    const params = [from];
    let where = `COALESCE(e.expense_date, e.created_at::date) >= $1::date`;
    if (to) {
      params.push(to);
      where += ` AND COALESCE(e.expense_date, e.created_at::date) <= $${params.length}::date`;
    }
    if (req.query.unit_id) {
      params.push(req.query.unit_id);
      where += ` AND e.unit_id = $${params.length}`;
    }
    if (req.query.paid_by) {
      params.push(req.query.paid_by);
      where += ` AND e.paid_by = $${params.length}`;
    }
    if (req.query.category) {
      params.push(normalizeExpenseCategory(req.query.category));
      where += ` AND COALESCE(e.category, 'other') = $${params.length}`;
    }
    const { rows } = await query(
      `SELECT e.*,
              COALESCE(u.unit_number, u.title) AS unit_name,
              COALESCE(u.project, u.compound) AS project
       FROM expenses e
       LEFT JOIN units u ON u.id = e.unit_id
       WHERE ${where}
       ORDER BY e.expense_date DESC NULLS LAST, e.created_at DESC
       LIMIT 200`,
      params
    );
    sendList(res, rows);
  } catch (e) {
    next(e);
  }
});

router.post('/expenses', requireRoles('admin'), async (req, res, next) => {
  try {
    const b = req.body;
    const category = normalizeExpenseCategory(b.category, 'other');
    const unitId = b.unit_id || null;
    if (category === 'other' && !unitId) {
      return res.status(400).json({ error: 'unit_id required for general expenses' });
    }
    const { assertPeriodOpen } = require('../../lib/finance/periodLock');
    await assertPeriodOpen(b.expense_date, 'This expense date');
    const { rows } = await query(
      `INSERT INTO expenses (unit_id, description, amount, paid_by, expense_date, notes, created_by, category)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [
        unitId,
        b.description,
        b.amount,
        b.paid_by || 'company',
        b.expense_date,
        b.notes,
        req.user.id,
        category,
      ]
    );
    await logAudit({
      userId: req.user.id,
      action: 'CREATE_EXPENSE',
      entityType: 'expense',
      entityId: rows[0].id,
      details: { before: null, after: { amount: rows[0].amount, expense_date: rows[0].expense_date, description: rows[0].description } },
    });
    res.status(201).json(rows[0]);
  } catch (e) {
    next(e);
  }
});

router.put('/expenses/:id', requireRoles('admin'), async (req, res, next) => {
  try {
    const b = req.body;
    const existing = await query(`SELECT * FROM expenses WHERE id = $1`, [req.params.id]);
    if (!existing.rows[0]) return res.status(404).json({ error: 'Expense not found' });
    const cur = existing.rows[0];
    const { assertPeriodOpen } = require('../../lib/finance/periodLock');
    await assertPeriodOpen(cur.expense_date, 'This expense date');
    if (b.expense_date) await assertPeriodOpen(b.expense_date, 'The new expense date');
    const category =
      b.category != null ? normalizeExpenseCategory(b.category, cur.category || 'other') : cur.category || 'other';
    const unitId =
      b.unit_id !== undefined ? b.unit_id || null : cur.unit_id;
    const { rows } = await query(
      `UPDATE expenses SET
         unit_id = $1,
         description = $2,
         amount = $3,
         paid_by = $4,
         expense_date = $5,
         notes = $6,
         category = $7
       WHERE id = $8
       RETURNING *`,
      [
        unitId,
        b.description != null ? b.description : cur.description,
        b.amount != null ? b.amount : cur.amount,
        b.paid_by != null ? b.paid_by : cur.paid_by,
        b.expense_date != null ? b.expense_date : cur.expense_date,
        b.notes !== undefined ? b.notes : cur.notes,
        category,
        req.params.id,
      ]
    );
    await logAudit({
      userId: req.user.id,
      action: 'UPDATE_EXPENSE',
      entityType: 'expense',
      entityId: rows[0].id,
      details: {
        before: { amount: cur.amount, expense_date: cur.expense_date, description: cur.description },
        after: { amount: rows[0].amount, expense_date: rows[0].expense_date, description: rows[0].description },
      },
    });
    res.json(rows[0]);
  } catch (e) {
    next(e);
  }
});

router.delete('/expenses/:id', requireRoles('admin'), async (req, res, next) => {
  try {
    const existing = await query(`SELECT * FROM expenses WHERE id = $1`, [req.params.id]);
    if (!existing.rows[0]) return res.status(404).json({ error: 'Expense not found' });
    const { assertPeriodOpen } = require('../../lib/finance/periodLock');
    await assertPeriodOpen(existing.rows[0].expense_date, 'This expense date');
    const { rowCount } = await query(`DELETE FROM expenses WHERE id = $1`, [req.params.id]);
    if (!rowCount) return res.status(404).json({ error: 'Expense not found' });
    await logAudit({
      userId: req.user.id,
      action: 'DELETE_EXPENSE',
      entityType: 'expense',
      entityId: req.params.id,
      details: { before: { amount: existing.rows[0].amount, expense_date: existing.rows[0].expense_date, description: existing.rows[0].description }, after: null },
    });
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

router.get('/commissions', requireRoles('admin'), async (_req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT c.*, s.full_name FROM commissions c
       JOIN staff_users s ON s.id = c.user_id
       ORDER BY c.created_at DESC LIMIT 200`
    );
    sendList(res, rows);
  } catch (e) {
    next(e);
  }
});

router.get('/dashboard/stats', async (req, res, next) => {
  try {
    const role = req.user?.role;
    // Same rule as the website's Dashboard page: CEO or a per-user grant (lib/pageAccess.js canOpenDashboard).
    const { canOpenDashboard, canSeeDashboardFinance } = require('../../lib/pageAccess');
    if (!canOpenDashboard(req.user)) return res.status(403).json({ error: 'You do not have access to the dashboard.' });
    const showFinance = canSeeDashboardFinance(req.user);
    const agentId = isReservationsAgent(req.user) ? req.user.id : null;
    const now = new Date();
    const { todayCairo, addCalendarDays, shiftMonth, adjustPayoutsDue } = require('../../lib/dates');
    const today = todayCairo(now);
    // Period for the figures: this month to date, or dates the CEO picked (anyone else's dates are ignored).
    const { dashboardPeriod } = require('../../lib/dashboardPeriod');
    const period = dashboardPeriod({
      from: req.query.from,
      to: req.query.to,
      isCeo: role === 'admin',
      today,
      clampFrom: clampFromDate,
    });
    if (period.error) return res.status(400).json({ error: period.error });
    const monthStart = period.from;
    const nextWeekStr = addCalendarDays(today, 7);

    const [
      totalUnitsRes,
      checkinsRes,
      checkoutsRes,
      upcomingRes,
      projectStatsRes,
      recentRes,
    ] = await Promise.all([
      query(
        `SELECT COUNT(*)::int AS cnt FROM units
         WHERE COALESCE(status, 'draft') NOT IN ('archived', 'cancelled', 'delisted')`
      ),
      query(
        `SELECT r.id, r.guest_name,
                COALESCE(u.unit_number, u.title, 'Unit') AS unit_name,
                u.unit_number,
                COALESCE(u.project, u.compound, 'Unassigned') AS project
         FROM reservations r
         JOIN units u ON u.id = r.unit_id
         WHERE r.check_in = $1::date
           AND r.status IN ('confirmed', 'pending', 'checked_in')
           AND ($2::int IS NULL OR r.sales_person_id = $2 OR r.created_by = $2)
         ORDER BY COALESCE(u.project, u.compound), u.title`,
        [today, agentId]
      ),
      query(
        `SELECT r.id, r.guest_name,
                COALESCE(u.unit_number, u.title, 'Unit') AS unit_name,
                u.unit_number,
                COALESCE(u.project, u.compound, 'Unassigned') AS project
         FROM reservations r
         JOIN units u ON u.id = r.unit_id
         WHERE r.check_out = $1::date
           AND r.status IN ('confirmed', 'checked_in', 'checked_out')
           AND ($2::int IS NULL OR r.sales_person_id = $2 OR r.created_by = $2)
         ORDER BY COALESCE(u.project, u.compound), u.title`,
        [today, agentId]
      ),
      query(
        `SELECT COUNT(*)::int AS cnt
         FROM reservations
         WHERE check_in BETWEEN $1::date AND $2::date
           AND status IN ('confirmed', 'pending')
           AND ($3::int IS NULL OR sales_person_id = $3 OR created_by = $3)`,
        [today, nextWeekStr, agentId]
      ),
      query(
        `SELECT
           COALESCE(u.project, u.compound, 'Unassigned') AS project,
           COUNT(DISTINCT u.id)::int AS total_units,
           COUNT(DISTINCT CASE WHEN r.status <> 'cancelled' THEN r.id END)::int AS total_reservations,
           COUNT(DISTINCT CASE
             WHEN r.status IN ('confirmed', 'checked_in')
              AND r.check_in <= CURRENT_DATE
              AND r.check_out > CURRENT_DATE
             THEN u.id
           END)::int AS occupied_units
         FROM units u
         LEFT JOIN reservations r ON r.unit_id = u.id
           AND ($1::int IS NULL OR r.sales_person_id = $1 OR r.created_by = $1)
         WHERE COALESCE(u.status, 'draft') NOT IN ('archived', 'cancelled', 'delisted')
         GROUP BY COALESCE(u.project, u.compound, 'Unassigned')
         ORDER BY COALESCE(u.project, u.compound, 'Unassigned')`,
        [agentId]
      ),
      query(
        `SELECT r.id, r.guest_name, r.check_in, r.check_out,
                r.total_amount, r.payment_status, r.status,
                COALESCE(u.unit_number, u.title, 'Unit') AS unit_name
         FROM reservations r
         LEFT JOIN units u ON u.id = r.unit_id
         WHERE r.status <> 'cancelled'
           AND ($1::int IS NULL OR r.sales_person_id = $1 OR r.created_by = $1)
         ORDER BY r.created_at DESC
         LIMIT 6`,
        [agentId]
      ),
    ]);

    const projectStats = projectStatsRes.rows.map((p) => {
      const total = Number(p.total_units) || 0;
      const occupied = Number(p.occupied_units) || 0;
      return {
        project: p.project,
        total_units: total,
        total_reservations: Number(p.total_reservations) || 0,
        occupied_units: occupied,
        occupancy_pct: total > 0 ? Math.round((occupied / total) * 100) : 0,
      };
    });

    const totalReservations = projectStats.reduce((s, p) => s + p.total_reservations, 0);

    
    const kpiFrom = monthStart;
    const kpiTo = period.to;
    const totalUnitsCount = Number(totalUnitsRes.rows[0].cnt) || 0;
    const daySpan = Math.max(
      1,
      Math.round((new Date(`${kpiTo}T00:00:00Z`) - new Date(`${kpiFrom}T00:00:00Z`)) / 86400000) + 1
    );

    const [{ rows: nightRows }, { rows: notReadyRows }, { rows: ownerFinRows }, channelRevenue] =
      await Promise.all([
        query(
          `SELECT
             COALESCE(SUM(GREATEST(
               LEAST(r.check_out::date, $2::date) - GREATEST(r.check_in::date, $1::date),
               0
             )), 0)::float AS booked_nights,
             COALESCE(SUM(
               CASE WHEN r.nights > 0 AND r.total_amount > 0
                 THEN r.total_amount * (
                   GREATEST(
                     LEAST(r.check_out::date, $2::date) - GREATEST(r.check_in::date, $1::date),
                     0
                   )::float / NULLIF(r.nights, 0)
                 )
                 ELSE 0
               END
             ), 0)::float AS gross
           FROM reservations r
           WHERE r.status IN ('confirmed', 'checked_in', 'checked_out', 'pending')
             AND r.check_in < ($2::date + INTERVAL '1 day')
             AND r.check_out > $1::date
             AND ($3::int IS NULL OR r.sales_person_id = $3 OR r.created_by = $3)`,
          [kpiFrom, kpiTo, agentId]
        ),
        query(
          `SELECT r.id, r.guest_name,
                  COALESCE(u.unit_number, u.title, 'Unit') AS unit_name,
                  u.unit_number,
                  COALESCE(u.project, u.compound, 'Unassigned') AS project,
                  u.ops_status,
                  CASE
                    WHEN u.ops_status = 'maintenance' THEN 'maintenance'
                    WHEN NOT EXISTS (
                      SELECT 1 FROM housekeeping_tasks t
                      WHERE t.unit_id = u.id
                        AND t.reservation_id = r.id
                        AND t.status = 'ready'
                    ) THEN 'not_ready'
                    ELSE 'ok'
                  END AS risk_reason
           FROM reservations r
           JOIN units u ON u.id = r.unit_id
           WHERE r.check_in = $1::date
             AND r.status IN ('confirmed', 'pending', 'checked_in')
             AND ($2::int IS NULL OR r.sales_person_id = $2 OR r.created_by = $2)
             AND (
               u.ops_status = 'maintenance'
               OR NOT EXISTS (
                 SELECT 1 FROM housekeeping_tasks t
                 WHERE t.unit_id = u.id
                   AND (
                     t.reservation_id = r.id
                     OR t.due_at::date = r.check_in
                     -- A turnover clean after the previous guest, done in the 3 days before arrival, counts.
                     OR (t.source = 'checkout' AND COALESCE(t.clean_date, t.due_at::date) BETWEEN r.check_in - 3 AND r.check_in)
                   )
                   AND t.status = 'ready'
               )
             )
           ORDER BY COALESCE(u.project, u.compound), u.title`,
          [today, agentId]
        ),
        showFinance
          ? query(
              `SELECT r.*, u.company_commission_pct, u.company_commission_owner_pct,
                      u.commission_mode, u.commission_tenant_pct, u.utilities_cost
               FROM reservations r
               JOIN units u ON u.id = r.unit_id
               WHERE r.status <> 'cancelled' AND r.check_in >= $1::date
                 AND ($2::int IS NULL OR r.sales_person_id = $2 OR r.created_by = $2)`,
              [FINANCIAL_EPOCH, agentId]
            )
          : Promise.resolve({ rows: [] }),
        showFinance
          ? channelRevenueSummary({ from: monthStart, to: period.to, agentId })
          : Promise.resolve({ channels: [], totals: { count: 0, gross: 0, commission: 0, net: 0 } }),
      ]);

    const bookedNights = Number(nightRows[0]?.booked_nights) || 0;
    const gross = Number(nightRows[0]?.gross) || 0;
    const availableNights = Math.max(1, totalUnitsCount * daySpan);
    const occupancyRate = availableNights > 0 ? bookedNights / availableNights : 0;
    const adr = bookedNights > 0 ? gross / bookedNights : 0;
    const revpar = adr * occupancyRate;

    let payoutsDue = 0;
    for (const r of ownerFinRows) {
      const utilitiesAmount = reservationUtilitiesAmount(r, r.utilities_cost);
      const fin = calcReservationFinancials(r, { ...r, utilities_amount: utilitiesAmount });
      payoutsDue += fin.ownerNet;
    }
    if (showFinance && payoutsDue) {
      const [{ rows: settlementRows }, { rows: payoutRows }] = await Promise.all([
        query(`SELECT COALESCE(SUM(net_amount), 0)::float AS total FROM owner_settlements WHERE status = 'paid'`),
        query(
          `SELECT COALESCE(SUM(p.amount), 0)::float AS total
           FROM owner_payout_requests p
           WHERE p.status IN ('paid', 'approved')
             AND (
               p.settlement_id IS NULL
               OR NOT EXISTS (
                 SELECT 1 FROM owner_settlements s
                 WHERE s.id = p.settlement_id AND s.status = 'paid'
               )
             )`
        ),
      ]);
      payoutsDue = adjustPayoutsDue(
        payoutsDue,
        settlementRows[0]?.total,
        payoutRows[0]?.total
      );
    }

    const kpis = {
      from: kpiFrom,
      to: kpiTo,
      booked_nights: Math.round(bookedNights * 10) / 10,
      available_nights: availableNights,
      occupancy_rate_pct: Math.round(occupancyRate * 1000) / 10,
      adr: Math.round(adr * 100) / 100,
      revpar: Math.round(revpar * 100) / 100,
      payouts_due: Math.round(payoutsDue * 100) / 100,
      units_not_ready_today: notReadyRows.length,
    };
    const unitsAtRisk = notReadyRows;

    let finance = null;
    let monthlyRevenue = [];
    if (role === 'admin') {
      
      const booksOpen = today >= FINANCIAL_EPOCH;
      // One definition with the Financial System: this month's stays by check-in (full bill, this month only),
      // money actually received (successful, approved), and what guests still owe from the full bill.
      const { reservationBill } = require('../../lib/reservationBill');
      // Default: the whole calendar month by check-in (as before). A picked period ends on its last day.
      const monthEnd = period.custom ? addCalendarDays(period.to, 1) : shiftMonth(monthStart, 1);
      const [monthStays, monthPaid, openStays] = await Promise.all([
        booksOpen
          ? query(
              `SELECT r.* FROM reservations r
               WHERE r.status::text <> 'cancelled' AND r.check_in >= $1::date AND r.check_in < $2::date`,
              [monthStart, monthEnd]
            )
          : Promise.resolve({ rows: [] }),
        booksOpen
          ? query(
              `SELECT COALESCE(SUM(p.amount), 0)::float AS total
               FROM payments p
               LEFT JOIN reservations r ON r.id = p.reservation_id
               WHERE COALESCE(p.payment_date, p.created_at::date) >= $1::date
                 AND COALESCE(p.payment_date, p.created_at::date) < $2::date
                 AND p.status = 'successful' AND COALESCE(p.is_approved, 0) = 1
                 AND COALESCE(p.kind, 'collection') <> 'forfeit'
                 AND (p.reservation_id IS NULL OR r.status IS DISTINCT FROM 'cancelled')`,
              [monthStart, monthEnd]
            )
          : Promise.resolve({ rows: [{ total: 0 }] }),
        query(
          `SELECT r.* FROM reservations r
           WHERE r.status::text <> 'cancelled' AND r.check_in >= $1::date
             AND COALESCE(r.payment_status, '') <> 'paid'`,
          [FINANCIAL_EPOCH]
        ),
      ]);
      const billTotal = (rows, key) => rows.reduce((s, r) => s + (Number(reservationBill(r)[key]) || 0), 0);

      finance = {
        monthRevenue: Math.round(billTotal(monthStays.rows, 'total') * 100) / 100,
        monthPaid: Number(monthPaid.rows[0].total) || 0,
        pendingPayments: Math.round(billTotal(openStays.rows, 'toCollect') * 100) / 100,
        payoutsDue: kpis.payouts_due,
      };

      for (let i = 5; i >= 0; i--) {
        const start = shiftMonth(today, -i);
        const y = start.slice(0, 4);
        const m = start.slice(5, 7);
        if (start < FINANCIAL_EPOCH) {
          monthlyRevenue.push({ month: `${y}-${m}`, revenue: 0 });
          continue;
        }
        const lastDay = addCalendarDays(shiftMonth(start, 1), -1);
        const rev = await query(
          `SELECT COALESCE(SUM(total_amount), 0)::float AS total
           FROM reservations
           WHERE status <> 'cancelled'
             AND check_in BETWEEN $1::date AND $2::date`,
          [start, lastDay]
        );
        monthlyRevenue.push({ month: `${y}-${m}`, revenue: Number(rev.rows[0].total) || 0 });
      }
    }

    const recentReservations = showFinance
      ? recentRes.rows
      : recentRes.rows.map(({ total_amount, ...row }) => row);
    res.json({
      period: { from: period.from, to: period.to, custom: period.custom },
      units: { total: totalUnitsCount },
      reservations: { total: totalReservations },
      finance: showFinance ? finance : null,
      kpis: showFinance
        ? kpis
        : {
            from: kpis.from,
            to: kpis.to,
            booked_nights: kpis.booked_nights,
            available_nights: kpis.available_nights,
            occupancy_rate_pct: kpis.occupancy_rate_pct,
            units_not_ready_today: kpis.units_not_ready_today,
          },
      unitsAtRisk,
      calendar: {
        upcomingCheckins: Number(upcomingRes.rows[0].cnt) || 0,
        checkinsToday: checkinsRes.rows,
        checkoutsToday: checkoutsRes.rows,
        checkinsCount: checkinsRes.rows.length,
        checkoutsCount: checkoutsRes.rows.length,
      },
      projectStats,
      monthlyRevenue: showFinance ? monthlyRevenue : [],
      revenueByChannel: showFinance ? channelRevenue : { channels: [], totals: { count: 0, gross: 0, commission: 0, net: 0 } },
      recentReservations,
    });
  } catch (e) {
    next(e);
  }
});


router.get('/hr/employees', requireRoles(...HR_ROUTE_ROLES), async (_req, res, next) => {
  try {
    const { rows } = await query(`SELECT * FROM employees ORDER BY name`);
    sendList(res, rows);
  } catch (e) {
    next(e);
  }
});

router.post('/hr/employees', requireRoles(...HR_ROUTE_ROLES), async (req, res, next) => {
  try {
    const b = req.body;
    const { rows } = await query(
      `INSERT INTO employees (name, phone, salary_system, base_salary, performance_pct)
       VALUES ($1,$2,$3,$4,COALESCE($5,40)) RETURNING *`,
      [b.name, b.phone, b.salary_system, b.base_salary, b.performance_pct]
    );
    res.status(201).json(rows[0]);
  } catch (e) {
    next(e);
  }
});

router.get('/tasks', async (req, res, next) => {
  try {
    if (req.user.role === 'owner') return res.status(403).json({ error: 'Forbidden' });
    const { rows } = await query(`SELECT * FROM tasks ORDER BY created_at DESC`);
    sendList(res, rows);
  } catch (e) {
    next(e);
  }
});

router.post('/tasks', async (req, res, next) => {
  try {
    if (req.user.role === 'owner') return res.status(403).json({ error: 'Forbidden' });
    const b = req.body;
    const { rows } = await query(
      `INSERT INTO tasks (title, description, priority, status, assigned_to, created_by, due_date)
       VALUES ($1,$2,COALESCE($3,'medium'),COALESCE($4,'not_started'),$5,$6,$7) RETURNING *`,
      [b.title, b.description, b.priority, b.status, b.assigned_to, req.user.id, b.due_date]
    );
    res.status(201).json(rows[0]);
  } catch (e) {
    next(e);
  }
});

router.get('/petty-cash', requireRoles(...PETTY_CASH_ROLES), async (req, res, next) => {
  try {
    const from = clampFromDate(req.query.from_date);
    const location = req.query.location;
    const unitId = req.query.unit_id || null;
    const paidBy = req.query.paid_by || null;
    const allowedLocations = await pettyCashLocationsFor(req.user);
    if (location && !allowedLocations.includes(location)) {
      return res.status(403).json({ error: 'No access to this petty cash location' });
    }
    await refreshBooksReset();
    const params = [from];
    let sql = `
      SELECT pc.*,
             COALESCE(u.unit_number, u.title) AS unit_name,
             u.unit_number,
             COALESCE(u.project, u.compound) AS project,
             ow.full_name AS owner_name,
             maker.full_name AS created_by_name,
             pc.entry_type AS type,
             pc.entry_date AS expense_date
      FROM petty_cash pc
      LEFT JOIN units u ON u.id = pc.unit_id
      LEFT JOIN staff_users ow ON ow.id = pc.owner_id
      LEFT JOIN staff_users maker ON maker.id = pc.created_by
      WHERE pc.entry_date >= $1::date${afterReset('pc.created_at')}`;
    if (location) {
      params.push(location);
      sql += ` AND pc.location = $${params.length}`;
    } else if (req.user.role !== 'admin') {
      params.push(allowedLocations);
      sql += ` AND pc.location = ANY($${params.length}::text[])`;
    }
    if (unitId) {
      params.push(unitId);
      sql += ` AND pc.unit_id = $${params.length}`;
    }
    if (paidBy) {
      params.push(paidBy);
      sql += ` AND pc.paid_by = $${params.length}`;
    }
    sql += ' ORDER BY pc.entry_date DESC, pc.created_at DESC LIMIT 5000';
    const { rows } = await query(sql, params);
    sendList(
      res,
      rows.map((r) => ({
        ...r,
        type: r.entry_type || r.type,
        expense_date: r.entry_date || r.expense_date,
      }))
    );
  } catch (e) {
    next(e);
  }
});

router.post(
  '/petty-cash',
  requireRoles(...PETTY_CASH_ROLES),
  setCloudinaryFolder(FOLDER_PAYMENTS),
  upload.single('transfer_proof'),
  attachCloudinaryUrls,
  async (req, res, next) => {
  const client = await pool.connect();
  try {
    const b = req.body || {};
    const entryKind = ['loan', 'finance_transfer', 'ops_collection', 'standard'].includes(b.entry_kind)
      ? b.entry_kind
      : 'standard';
    const entryType = entryKind === 'finance_transfer' || entryKind === 'ops_collection'
      ? 'in'
      : String(b.entry_type || b.type || 'out').toLowerCase() === 'in'
        ? 'in'
        : 'out';
    const paidBy =
      entryType === 'in'
        ? 'company'
        : ['owner', 'tenant', 'company'].includes(String(b.paid_by || '').toLowerCase())
          ? String(b.paid_by).toLowerCase()
          : 'company';
    const unitId = b.unit_id || null;
    const ownerId =
      paidBy === 'owner' && b.owner_id != null && b.owner_id !== ''
        ? Number(b.owner_id)
        : null;
    const amount = parseFloat(b.amount);
    const description = String(b.description || '').trim();
    const entryDate = b.expense_date || b.entry_date || null;
    const location = b.location || 'north_coast';
    const proofPath = req.file?.path || req.file?.secure_url || b.transfer_proof_path || null;
    const proofName = req.file?.originalname || b.transfer_proof_name || null;

    if (!(await canUsePettyCashLocation(req.user, location))) {
      return res.status(403).json({ error: 'No access to this petty cash location' });
    }
    if (!description || Number.isNaN(amount) || amount < 0) {
      return res.status(400).json({ error: 'Description and amount are required' });
    }
    const { todayCairo, isoDateOr } = require('../../lib/dates');
    const { assertPeriodOpen } = require('../../lib/finance/periodLock');
    await assertPeriodOpen(isoDateOr(entryDate, todayCairo()), 'This petty cash date');
    if (entryType === 'out' && entryKind !== 'loan' && !proofPath) {
      return res.status(400).json({ error: 'Transfer proof is required for cash out' });
    }
    if (unitId) {
      const unitDrawerError = await assertPettyUnitLocation(unitId, location);
      if (unitDrawerError) return res.status(400).json({ error: unitDrawerError });
    }
    if (entryType === 'out' && paidBy === 'owner') {
      if (!ownerId || Number.isNaN(ownerId)) {
        return res.status(400).json({ error: 'Select which owner pays this cost' });
      }
      if (!unitId) {
        return res.status(400).json({ error: 'Select a unit belonging to that owner' });
      }
      const { rows: linkRows } = await query(
        `SELECT 1 FROM owner_units WHERE owner_id = $1 AND unit_id = $2`,
        [ownerId, unitId]
      );
      if (!linkRows[0]) {
        return res.status(400).json({ error: 'That unit is not linked to the selected owner' });
      }
    }

    await client.query('BEGIN');

    let linkedExpenseId = null;
    let status = 'open';

    
    if (entryType === 'out' && paidBy === 'owner' && ownerId && unitId) {
      // The cash left this petty drawer: the books credit the drawer, with no automatic VAT / WHT.
      const exp = await client.query(
        `INSERT INTO expenses (
           unit_id, description, amount, paid_by, expense_date, notes, created_by, category, owner_id,
           paid_from_account, tax_mode
         ) VALUES ($1,$2,$3,'owner',COALESCE($4::date, CURRENT_DATE),$5,$6,'other',$7,
           COALESCE((SELECT account_code FROM petty_cash_accounts WHERE location_key = $8), '108000'), 'none')
         RETURNING id`,
        [
          unitId,
          description,
          amount,
          entryDate,
          b.notes || 'From petty cash',
          req.user.id,
          ownerId,
          location,
        ]
      );
      linkedExpenseId = exp.rows[0].id;
      status = 'moved';
    }

    const { rows } = await client.query(
      `INSERT INTO petty_cash (
         location, description, amount, entry_type, entry_date, created_by,
         unit_id, paid_by, notes, status, is_advance, res_from_date, res_to_date,
         linked_expense_id, moved_to, owner_id, transfer_proof_path, transfer_proof_name,
         entry_kind
       ) VALUES (
         $1,$2,$3,$4,COALESCE($5::date, CURRENT_DATE),$6,
         $7,$8,$9,$10,COALESCE($11,0),$12,$13,$14,$15,$16,$17,$18,$19
       ) RETURNING *`,
      [
        location,
        description,
        amount,
        entryType,
        entryDate,
        req.user.id,
        unitId,
        paidBy,
        b.notes || null,
        status,
        b.is_advance ? 1 : 0,
        b.res_from_date || null,
        b.res_to_date || null,
        linkedExpenseId,
        linkedExpenseId ? 'expenses' : null,
        ownerId,
        proofPath,
        proofName,
        entryKind,
      ]
    );

    await client.query('COMMIT');
    const row = rows[0];
    res.status(201).json({
      ...row,
      type: row.entry_type,
      expense_date: row.entry_date,
    });
  } catch (e) {
    try {
      await client.query('ROLLBACK');
    } catch (_) {}
    next(e);
  } finally {
    client.release();
  }
});

router.patch('/petty-cash/:id', requireRoles(...PETTY_CASH_ROLES), async (req, res, next) => {
  try {
    const b = req.body || {};
    const { rows: existingRows } = await query(`SELECT * FROM petty_cash WHERE id = $1`, [
      req.params.id,
    ]);
    const existing = existingRows[0];
    if (!existing) return res.status(404).json({ error: 'Not found' });
    const { assertPeriodOpen } = require('../../lib/finance/periodLock');
    await assertPeriodOpen(existing.entry_date, 'This petty cash date');
    if (b.expense_date || b.entry_date) {
      await assertPeriodOpen(b.expense_date || b.entry_date, 'The new petty cash date');
    }
    if (
      !(await canUsePettyCashLocation(req.user, existing.location)) ||
      (b.location && !(await canUsePettyCashLocation(req.user, b.location)))
    ) {
      return res.status(403).json({ error: 'No access to this petty cash location' });
    }
    if (existing.status === 'moved') {
      return res.status(400).json({ error: 'Cannot edit an entry that was moved to expenses' });
    }
    const nextUnitId = b.unit_id !== undefined ? b.unit_id || null : existing.unit_id;
    const nextLocation = b.location || existing.location;
    if (nextUnitId) {
      const unitDrawerError = await assertPettyUnitLocation(nextUnitId, nextLocation);
      if (unitDrawerError) return res.status(400).json({ error: unitDrawerError });
    }

    const entryType =
      b.entry_type != null || b.type != null
        ? String(b.entry_type || b.type).toLowerCase() === 'in'
          ? 'in'
          : 'out'
        : existing.entry_type;
    const paidBy =
      b.paid_by != null
        ? String(b.paid_by).toLowerCase()
        : existing.paid_by || 'company';

    const { rows } = await query(
      `UPDATE petty_cash SET
         description = COALESCE($1, description),
         amount = COALESCE($2, amount),
         entry_type = $3,
         entry_date = COALESCE($4::date, entry_date),
         unit_id = COALESCE($5, unit_id),
         paid_by = $6,
         notes = COALESCE($7, notes),
         is_advance = COALESCE($8, is_advance),
         res_from_date = COALESCE($9::date, res_from_date),
         res_to_date = COALESCE($10::date, res_to_date),
         location = COALESCE($11, location)
       WHERE id = $12
       RETURNING *`,
      [
        b.description ?? null,
        b.amount != null ? parseFloat(b.amount) : null,
        entryType,
        b.expense_date || b.entry_date || null,
        b.unit_id !== undefined ? b.unit_id || null : null,
        paidBy,
        b.notes ?? null,
        b.is_advance != null ? (b.is_advance ? 1 : 0) : null,
        b.res_from_date || null,
        b.res_to_date || null,
        b.location || null,
        req.params.id,
      ]
    );
    const row = rows[0];
    res.json({ ...row, type: row.entry_type, expense_date: row.entry_date });
  } catch (e) {
    next(e);
  }
});

router.post('/petty-cash/:id/move', requireRoles('admin'), async (req, res, next) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: existingRows } = await client.query(`SELECT * FROM petty_cash WHERE id = $1 FOR UPDATE`, [
      req.params.id,
    ]);
    const pc = existingRows[0];
    if (!pc) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Not found' });
    }
    if (pc.status === 'moved' || pc.linked_expense_id) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Already moved to expenses' });
    }
    if (pc.entry_type !== 'out') {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Only cash-out entries can move to expenses' });
    }
    if ((pc.paid_by || 'company') === 'owner' && (!pc.unit_id || !pc.owner_id)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Owner and unit required for owner-paid entries' });
    }

    const paidBy = pc.paid_by || 'company';

    const exp = await client.query(
      `INSERT INTO expenses (
         unit_id, description, amount, paid_by, expense_date, notes, created_by, category, owner_id,
         paid_from_account, tax_mode
       ) VALUES ($1,$2,$3,$4,COALESCE($5::date, CURRENT_DATE),$6,$7,'other',$8,
         COALESCE((SELECT account_code FROM petty_cash_accounts WHERE location_key = $9), '108000'), 'none')
       RETURNING *`,
      [
        pc.unit_id,
        pc.description,
        pc.amount,
        paidBy,
        pc.entry_date,
        pc.notes || 'From petty cash',
        req.user.id,
        paidBy === 'owner' ? pc.owner_id : null,
        pc.location,
      ]
    );

    const { rows } = await client.query(
      `UPDATE petty_cash SET
         status = 'moved',
         moved_to = 'expenses',
         linked_expense_id = $1
       WHERE id = $2
       RETURNING *`,
      [exp.rows[0].id, pc.id]
    );

    if (paidBy === 'company') {
      try {
        await client.query(
          `INSERT INTO cash_ledger (entry_type, category, description, amount, entry_date, reference, created_by)
           VALUES ('out','petty_cash',$1,$2,COALESCE($3::date, CURRENT_DATE),$4,$5)`,
          [
            pc.description,
            pc.amount,
            pc.entry_date,
            `petty_cash:${pc.id}`,
            req.user.id,
          ]
        );
      } catch (_) {
        
      }
    }

    await client.query('COMMIT');
    const row = rows[0];
    res.json({ ...row, type: row.entry_type, expense_date: row.entry_date, expense: exp.rows[0] });
  } catch (e) {
    try {
      await client.query('ROLLBACK');
    } catch (_) {}
    next(e);
  } finally {
    client.release();
  }
});

router.post('/petty-cash/:id/pay', requireRoles('admin'), async (req, res, next) => {
  const client = await pool.connect();
  try {
    const reservationId = Number(req.body?.reservation_id);
    const paymentMethod = req.body?.payment_method || 'cash';
    if (!reservationId) return res.status(400).json({ error: 'reservation_id required' });

    await client.query('BEGIN');
    const { rows: existingRows } = await client.query(`SELECT * FROM petty_cash WHERE id = $1 FOR UPDATE`, [
      req.params.id,
    ]);
    const pc = existingRows[0];
    if (!pc) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Not found' });
    }
    if (pc.status === 'moved') {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Entry already moved' });
    }

    const { rows: resRows } = await client.query(`SELECT id, unit_id FROM reservations WHERE id = $1`, [
      reservationId,
    ]);
    if (!resRows[0]) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Reservation not found' });
    }

    const pay = await client.query(
      `INSERT INTO payments (
         reservation_id, amount, payment_method, payment_date, notes, created_by,
         status, is_approved
       ) VALUES ($1,$2,$3,COALESCE($4::date, CURRENT_DATE),$5,$6,'successful',1)
       RETURNING *`,
      [
        reservationId,
        pc.amount,
        paymentMethod,
        pc.entry_date,
        `From petty cash #${pc.id}: ${pc.description}`,
        req.user.id,
      ]
    );

    const { rows } = await client.query(
      `UPDATE petty_cash SET
         status = 'moved',
         moved_to = 'payment',
         linked_reservation_id = $1
       WHERE id = $2
       RETURNING *`,
      [reservationId, pc.id]
    );

    await client.query('COMMIT');
    const row = rows[0];
    res.json({ ...row, type: row.entry_type, expense_date: row.entry_date, payment: pay.rows[0] });
  } catch (e) {
    try {
      await client.query('ROLLBACK');
    } catch (_) {}
    next(e);
  } finally {
    client.release();
  }
});

router.get('/cashflow', requireRoles('admin'), async (req, res, next) => {
  try {
    const from = clampFromDate(req.query.from_date);
    const to = req.query.to_date || null;
    const params = [from];
    let where = `entry_date >= $1::date`;
    if (to) {
      params.push(to);
      where += ` AND entry_date <= $${params.length}::date`;
    }
    const { rows } = await query(
      `SELECT entry_type, sum(amount)::real AS total FROM cash_ledger WHERE ${where} GROUP BY entry_type`,
      params
    );
    const { rows: recent } = await query(
      `SELECT * FROM cash_ledger WHERE ${where} ORDER BY entry_date DESC LIMIT 50`,
      params
    );
    res.json({ summary: rows, recent });
  } catch (e) {
    next(e);
  }
});

router.post('/treasury', requireRoles('admin'), async (req, res, next) => {
  try {
    const b = req.body;
    const { rows } = await query(
      `INSERT INTO cash_ledger (entry_type, category, description, amount, entry_date, reference, created_by)
       VALUES ($1,$2,$3,$4,COALESCE($5,CURRENT_DATE),$6,$7) RETURNING *`,
      [b.entry_type, b.category, b.description, b.amount, b.entry_date, b.reference, req.user.id]
    );
    res.status(201).json(rows[0]);
  } catch (e) {
    next(e);
  }
});

router.get('/owner-units/mine', requireRoles('admin', 'owner'), async (req, res, next) => {
  try {
    const ownerId = req.user.role === 'owner' ? req.user.id : req.query.owner_id || req.user.id;
    const { rows } = await query(
      `SELECT u.* FROM owner_units ou JOIN units u ON u.id = ou.unit_id WHERE ou.owner_id = $1`,
      [ownerId]
    );
    sendList(res, rows);
  } catch (e) {
    next(e);
  }
});

router.post('/owner-units', requireRoles('admin'), async (req, res, next) => {
  try {
    const { owner_id, unit_id } = req.body;
    const { rows } = await query(
      `INSERT INTO owner_units (owner_id, unit_id) VALUES ($1,$2)
       ON CONFLICT DO NOTHING RETURNING *`,
      [owner_id, unit_id]
    );
    res.status(201).json(rows[0] || { ok: true });
  } catch (e) {
    next(e);
  }
});

router.get('/notifications', async (req, res, next) => {
  try {
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 15));
    const { rows } = await query(
      `SELECT * FROM notifications
       WHERE user_id = $1 OR user_id IS NULL
       ORDER BY created_at DESC
       LIMIT $2`,
      [req.user.id, limit]
    );
    const unreadCount = rows.filter((n) => !n.is_read).length;
    
    const { rows: countRows } = await query(
      `SELECT COUNT(*)::int AS c FROM notifications
       WHERE (user_id = $1 OR user_id IS NULL) AND COALESCE(is_read, 0) = 0`,
      [req.user.id]
    );
    res.json({
      notifications: rows,
      unreadCount: countRows[0]?.c ?? unreadCount,
    });
  } catch (e) {
    next(e);
  }
});

router.get('/inquiries', requireRoles('admin', 'reservations'), async (_req, res, next) => {
  try {
    const { rows } = await query(`SELECT * FROM inquiries ORDER BY created_at DESC LIMIT 200`);
    sendList(res, rows);
  } catch (e) {
    next(e);
  }
});

router.get('/guest-bookings', requireRoles('admin', 'reservations'), async (req, res, next) => {
  try {
    const scope = bookingAssigneeClause(req.user, 'b', 1);
    const { rows } = await query(
      `SELECT * FROM bookings b WHERE TRUE${scope.clause} ORDER BY created_at DESC LIMIT 200`,
      scope.params
    );
    sendList(res, rows);
  } catch (e) {
    next(e);
  }
});

router.post('/pricing/sync', async (req, res, next) => {
  try {
    const configured = process.env.PRICING_SYNC_SECRET;
    const secret = req.headers['x-pricing-sync-secret'];
    const isAdmin = req.user.role === 'admin';
    if (!isAdmin) {
      if (!configured || secret !== configured) {
      return res.status(401).json({ error: 'Unauthorized' });
      }
    }
    const items = req.body.items || req.body;
    let n = 0;
    for (const item of items) {
      await query(
        `INSERT INTO unit_daily_prices (wp_post_id, date, price, currency, source, updated_at)
         VALUES ($1,$2,$3,COALESCE($4,'EGP'),COALESCE($5,'scraper'),now())
         ON CONFLICT (wp_post_id, date) DO UPDATE SET
           price = EXCLUDED.price, source = EXCLUDED.source, updated_at = now()`,
        [item.wp_post_id, item.date, item.price, item.currency, item.source]
      );
      n++;
    }
    res.json({ upserted: n });
  } catch (e) {
    next(e);
  }
});

module.exports = router;
