const jwt = require('jsonwebtoken');
const { query } = require('../config/db');
const { getServiceClient } = require('../config/supabase');
const { isPasswordPolicyExempt } = require('../lib/staffIdentity');
const { tokenVersionMatches } = require('../lib/staffAuthSessions');
const { grantsRoute } = require('../lib/pageAccess');

async function authStaff(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Unauthorized' });

    const payload = jwt.verify(token, process.env.JWT_SECRET);
    if (payload.kind && payload.kind !== 'staff') {
      return res.status(401).json({ error: 'Staff token required' });
    }

    const { rows } = await query(
      `SELECT id, username, email, full_name, role, is_active, sales_commission_pct, petty_cash_location,
              staff_code, base_salary, pending_base_salary, salary_change_status, is_first_login, page_access,
              COALESCE(auth_token_version, 0)::int AS auth_token_version
       FROM staff_users WHERE id = $1`,
      [payload.sub || payload.id]
    );
    if (!rows[0] || !rows[0].is_active) return res.status(401).json({ error: 'Unauthorized' });
    if (!tokenVersionMatches(payload, rows[0])) {
      return res.status(401).json({ error: 'Session expired. Please sign in again.' });
    }
    req.user = {
      ...rows[0],
      is_first_login:
        Boolean(Number(rows[0].is_first_login)) && !isPasswordPolicyExempt(rows[0].email),
    };
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid token' });
  }
}

function requireRoles(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
    if (roles.length && !roles.includes(req.user.role) && req.user.role !== 'admin') {
      // A per-user page grant (staff_users.page_access) opens the routes that belong to that page.
      if (grantsRoute(req)) return next();
      return res.status(403).json({ error: 'Forbidden' });
    }
    next();
  };
}


function requirePasswordChanged(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  const path = String(req.path || req.originalUrl || '');
  if (req.user.is_first_login && !path.includes('change-password')) {
    return res.status(423).json({
      error: 'Password change required before continuing',
      forcePasswordChange: true,
    });
  }
  next();
}

/** A deleted guest account's tokens stop working at once (lib/guestAccountDeletion). */
async function guestDeleted(id) {
  const { query } = require('../config/db');
  const { isDeletedGuest } = require('../lib/guestAccountDeletion');
  // A database hiccup must not sign every guest out: the token's own signature already checked out.
  return isDeletedGuest(query, id).catch((err) => {
    console.warn('[auth] deleted-guest check failed', err.message);
    return false;
  });
}

async function authGuest(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Unauthorized' });

    
    try {
      const payload = jwt.verify(token, process.env.JWT_SECRET);
      if (payload.kind === 'guest') {
        if (await guestDeleted(payload.sub)) return res.status(401).json({ error: 'This account was deleted' });
        req.guest = { id: payload.sub, email: payload.email };
        return next();
      }
    } catch {}

    
    const supabase = getServiceClient();
    if (
      supabase &&
      process.env.SUPABASE_URL &&
      !String(process.env.SUPABASE_URL).includes('xxxxx')
    ) {
      const { data, error } = await supabase.auth.getUser(token);
      if (!error && data?.user) {
        req.guest = data.user;
        return next();
      }
    }

    return res.status(401).json({ error: 'Invalid token' });
  } catch {
    return res.status(401).json({ error: 'Invalid token' });
  }
}

function optionalGuest(req, _res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return next();
  authGuest(req, { status: () => ({ json: () => {} }) }, () => next());
}

module.exports = { authStaff, authGuest, optionalGuest, requireRoles, requirePasswordChanged };
