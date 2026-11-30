// The web PMS's own permission rules, imported as-is so the app and the website can never disagree on who sees
// which page. This file only decides what the app *shows*; every request is still authorised by the server.
import { canAccess } from '@pms/permissions';
import type { StaffUser } from '@/api/endpoints/staff';
import type { IconName } from '@/components/ui';

export type ModuleKey = 'dashboard' | 'inbox' | 'crm' | 'inventory' | 'bookings' | 'operations' | 'promo_codes' | 'hr';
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

/** The approved mobile scope (Week 1 brief): HR excludes HR rules and job offers; finance is not in the app. */
export const MOBILE_MODULES: readonly MobileModule[] = [
  { key: 'dashboard', label: 'Dashboard', icon: 'grid-outline', pages: ['dashboard'], always: true },
  { key: 'inbox', label: 'Inbox', icon: 'chatbubbles-outline', pages: ['inbox'] },
  { key: 'crm', label: 'CRM', icon: 'people-outline', pages: ['leads', 'inbox_analytics', 'inbox_settings'] },
  {
    key: 'inventory',
    label: 'Inventory',
    icon: 'business-outline',
    pages: ['units', 'projects', 'acquisition', 'owner_statement', 'owner_blocks', 'owners', 'owner_comments', 'damage_reports'],
  },
  { key: 'bookings', label: 'Bookings', icon: 'calendar-outline', pages: ['reservations', 'website_bookings', 'schedule'] },
  {
    key: 'operations',
    label: 'Operations',
    icon: 'construct-outline',
    pages: ['operations', 'ops_checkins', 'ops_comments', 'hk_today', 'unit_inspections', 'ops_team', 'housekeeping', 'petty_cash'],
  },
  { key: 'promo_codes', label: 'Promo codes', icon: 'pricetag-outline', pages: ['promo_codes'] },
  {
    key: 'hr',
    label: 'HR',
    icon: 'id-card-outline',
    pages: ['clock_in', 'users', 'attendance', 'requests', 'holiday_access', 'deductions', 'payslip', 'payroll'],
  },
];

const TAB_MODULES: readonly ModuleKey[] = ['dashboard', 'inbox', 'bookings', 'operations'];

/** Property owners never get PMS access in the app, whatever pages their portal role lists. */
function isPmsUser(user: StaffUser | null | undefined): user is StaffUser {
  return !!user && user.role !== 'owner';
}

export function canOpenPage(user: StaffUser | null | undefined, page: string): boolean {
  return isPmsUser(user) && Boolean(canAccess(user, page));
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
