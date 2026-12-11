// The web PMS's own permission rules, imported as-is so the app and the website can never disagree on who sees
// which page. This file only decides what the app *shows*; every request is still authorised by the server.
import { customPageAccess } from '@pms/pageCatalog';
import {
  canAccess,
  canManageUnits as webCanManageUnits,
  canRequestLoan as webCanRequestLoan,
  canRequestStaffBenefits,
  canRequestWfh as webCanRequestWfh,
  hasPermission,
} from '@pms/permissions';
import type { StaffUser } from '@/api/endpoints/staff';
import type { IconName } from '@/components/ui';

/**
 * The only website PMS pages the app shows (owner's list, 2026-12-04): Dashboard, KPI, Audit Log, Live Inbox, Urgent
 * calls, Leads & Pipeline, Inbox Analytics, Units, Destinations, Owner leads, Owner Statement, Owner comments,
 * Reservations, Online requests, Schedule, Operations (with its tabs), Promo codes, Clock-ins, User Management,
 * Attendance, Requests, Holidays access, Deductions/Bonus, Payrolls, Job posts; plus Mail (added 2026-12-11, owner's
 * request). Every other page is closed in the app,
 * even by a direct link, whatever the person's website access.
 */
export const APP_PMS_PAGES: ReadonlySet<string> = new Set([
  'dashboard', 'kpi', 'audit_log',
  'inbox', 'leads', 'inbox_analytics', 'mail',
  'units', 'projects', 'acquisition', 'owner_statement', 'owner_comments',
  'reservations', 'website_bookings', 'schedule',
  'operations', 'ops_checkins', 'hk_today', 'housekeeping', 'ops_comments', 'unit_inspections', 'ops_team',
  'promo_codes',
  'clock_in', 'users', 'attendance', 'requests', 'holiday_access', 'deductions', 'payroll', 'job_offers',
]);

export type ModuleKey = 'dashboard' | 'inbox' | 'crm' | 'inventory' | 'bookings' | 'operations' | 'promo_codes' | 'hr' | 'management';
export type StaffTabKey = 'dashboard' | 'inbox' | 'bookings' | 'operations' | 'more';

export interface MobileModule {
  key: ModuleKey;
  label: string;
  icon: IconName;
  /** Page keys from Client/src/admin/utils/pageCatalog.js. */
  pages: string[];
  /** Shown to every non-owner staff member (the PMS home). */
  always?: boolean;
}

/**
 * The app's sections, holding only the pages in APP_PMS_PAGES. KPI and Audit Log are read views.
 * Each module lists the website pages of its sidebar section; every one has a screen (native, record list,
 * or a website link for desktop-only tools).
 */
export const MOBILE_MODULES: readonly MobileModule[] = [
  { key: 'dashboard', label: 'Dashboard', icon: 'grid-outline', pages: ['dashboard'], always: true },
  { key: 'inbox', label: 'Inbox', icon: 'chatbubbles-outline', pages: ['inbox'] },
  { key: 'crm', label: 'Inbox & CRM', icon: 'people-outline', pages: ['leads', 'inbox_analytics', 'mail'] },
  {
    key: 'inventory',
    label: 'Inventory',
    icon: 'business-outline',
    pages: ['units', 'projects', 'acquisition', 'owner_statement', 'owner_comments'],
  },
  { key: 'bookings', label: 'Bookings', icon: 'calendar-outline', pages: ['reservations', 'website_bookings', 'schedule'] },
  {
    key: 'operations',
    label: 'Operations',
    icon: 'construct-outline',
    pages: ['ops_checkins', 'hk_today', 'ops_comments', 'unit_inspections', 'ops_team'],
  },
  { key: 'promo_codes', label: 'Promo codes', icon: 'pricetag-outline', pages: ['promo_codes'] },
  {
    key: 'hr',
    label: 'HR',
    icon: 'id-card-outline',
    pages: ['clock_in', 'users', 'attendance', 'requests', 'holiday_access', 'deductions', 'payroll', 'job_offers'],
  },
  { key: 'management', label: 'KPI & Audit', icon: 'stats-chart-outline', pages: ['kpi', 'audit_log'] },
];

const TAB_MODULES: readonly ModuleKey[] = ['dashboard', 'inbox', 'bookings', 'operations'];

/** Property owners never get PMS access in the app, whatever pages their portal role lists. */
function isPmsUser(user: StaffUser | null | undefined): user is StaffUser {
  return !!user && user.role !== 'owner';
}

export function canOpenPage(user: StaffUser | null | undefined, page: string): boolean {
  return isPmsUser(user) && APP_PMS_PAGES.has(page) && Boolean(canAccess(user, page));
}

export function modulePages(user: StaffUser | null | undefined, key: ModuleKey): string[] {
  const mod = MOBILE_MODULES.find((m) => m.key === key);
  if (!mod || !isPmsUser(user)) return [];
  return mod.pages.filter((p) => canOpenPage(user, p));
}

export function visibleModules(user: StaffUser | null | undefined): MobileModule[] {
  if (!isPmsUser(user)) return [];
  return MOBILE_MODULES.filter((m) => m.always || modulePages(user, m.key).length > 0);
}

/** Dashboard, then Inbox / Bookings / Operations when the role can use them, then More. */
export function staffTabs(user: StaffUser | null | undefined): StaffTabKey[] {
  const visible = new Set(visibleModules(user).map((m) => m.key));
  if (!visible.size) return [];
  return [...TAB_MODULES.filter((k) => visible.has(k)), 'more'] as StaffTabKey[];
}

/** Modules reached from "More": everything visible that isn't a tab. */
export function moreModules(user: StaffUser | null | undefined): MobileModule[] {
  return visibleModules(user).filter((m) => !TAB_MODULES.includes(m.key));
}

/**
 * May this person change things on a page (not just read it)? Same rule as the server's page guard:
 * a per-user access map needs level 'write'; otherwise the role's page list decides (the route's own
 * role check on the server still applies on top).
 */
export function canWritePage(user: StaffUser | null | undefined, page: string): boolean {
  if (!canOpenPage(user, page)) return false;
  const custom = customPageAccess(user) as Record<string, { level?: string }> | null;
  if (custom) return custom[page]?.level === 'write';
  return true;
}

/** Website listing on/off for units: the website's own rule (canManageUnits). */
export function canPublishUnits(user: StaffUser | null | undefined): boolean {
  return canOpenPage(user, 'units') && Boolean(webCanManageUnits(user));
}

/** Operations check-in and check-out (opsCheckins.js: OPS_ROLES = admin, operations, operations_supervisor). */
export function canRunCheckins(user: StaffUser | null | undefined): boolean {
  if (!canWritePage(user, 'ops_checkins')) return false;
  return ['admin', 'operations', 'operations_supervisor'].includes(user!.role) || !!customPageAccess(user);
}

/** The full dashboard page (KPIs, today's arrivals and departures, units at risk). */
export function canSeeDashboardStats(user: StaffUser | null | undefined): boolean {
  return canOpenPage(user, 'dashboard');
}

/**
 * An action on an Operations page, by the website's own permission names (permissions.js hasPermission):
 * 'ops_checkins:write' (collect, comment, hand over, check out), 'ops_checkins:assign' and 'hk_today:assign'
 * (supervisors), 'hk_today:write' (start / finish a clean), 'ops_comments:write' (mark reviewed).
 * Per-user maps need level 'write' for anything but reading.
 */
export function canOps(user: StaffUser | null | undefined, permission: string): boolean {
  const page = permission.split(':')[0]!;
  return canOpenPage(user, page) && Boolean(hasPermission(user, permission));
}

/** Leave and WFH / loan requests for oneself: the website's rules (no CEO or owner requests; WFH not for field roles). */
export function canRequestLeave(user: StaffUser | null | undefined): boolean {
  return canWritePage(user, 'requests') && Boolean(canRequestStaffBenefits(user));
}
export function canRequestLoan(user: StaffUser | null | undefined): boolean {
  return canWritePage(user, 'requests') && Boolean(webCanRequestLoan(user));
}
export function canRequestWfh(user: StaffUser | null | undefined): boolean {
  return canWritePage(user, 'requests') && Boolean(webCanRequestWfh(user));
}
