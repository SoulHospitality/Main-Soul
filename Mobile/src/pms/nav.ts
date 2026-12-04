import { dockItems, visibleNavSections } from '@pms/navSections';
import { customPageAccess } from '@pms/pageCatalog';
import type { Href } from 'expo-router';
import type { StaffUser } from '@/api/endpoints/staff';
import type { IconName } from '@/components/ui';
import { canOpenPage } from './access';

/** The website menu's lucide icons, as the app's Ionicons. */
const ICONS: Record<string, IconName> = {
  LayoutDashboard: 'grid-outline',
  Target: 'locate-outline',
  ClipboardList: 'clipboard-outline',
  Globe: 'globe-outline',
  MessageSquareText: 'chatbox-ellipses-outline',
  PhoneCall: 'call-outline',
  BarChart3: 'bar-chart-outline',
  Sliders: 'options-outline',
  Bot: 'hardware-chip-outline',
  Building2: 'business-outline',
  Building: 'location-outline',
  Briefcase: 'briefcase-outline',
  FileBarChart2: 'document-text-outline',
  CalendarDays: 'calendar-outline',
  UserCircle: 'person-circle-outline',
  ShieldAlert: 'warning-outline',
  CalendarRange: 'calendar-number-outline',
  KeyRound: 'key-outline',
  Wallet: 'wallet-outline',
  Landmark: 'library-outline',
  BadgeDollarSign: 'cash-outline',
  Tag: 'pricetag-outline',
  Fingerprint: 'finger-print-outline',
  Users: 'people-outline',
  Clock: 'time-outline',
  Inbox: 'file-tray-full-outline',
  ShieldCheck: 'shield-checkmark-outline',
  MinusCircle: 'remove-circle-outline',
  Receipt: 'receipt-outline',
};

/**
 * Where each website PMS page opens in the app, by page key. Pages without an app screen (finance, KPI, audit,
 * reports, HR rules, website settings…) are left out of the menu and dock: the app never opens the website.
 */
type Target = { href: Href };
const TARGETS: Record<string, Target> = {
  dashboard: { href: '/staff' },
  inbox: { href: '/staff/inbox' },
  leads: { href: '/staff/crm' },
  inbox_analytics: { href: '/staff/records/inbox-analytics' },
  inbox_settings: { href: '/staff/records/inbox-settings' },
  units: { href: '/staff/units' },
  projects: { href: '/staff/records/destinations' },
  acquisition: { href: '/staff/records/owner-leads' },
  owner_statement: { href: '/staff/owner-statement' },
  owner_blocks: { href: '/staff/records/owner-blocks' },
  owners: { href: '/staff/records/owners' },
  owner_comments: { href: '/staff/records/owner-comments' },
  damage_reports: { href: '/staff/records/damage-reports' },
  reservations: { href: '/staff/bookings' },
  website_bookings: { href: '/staff/records/website-requests' },
  schedule: { href: '/staff/schedule' },
  operations: { href: '/staff/operations' },
  petty_cash: { href: '/staff/records/petty-cash' },
  promo_codes: { href: '/staff/promo' },
  clock_in: { href: '/staff/clock' },
  users: { href: '/staff/users' },
  attendance: { href: '/staff/attendance' },
  requests: { href: '/staff/requests' },
  holiday_access: { href: '/staff/records/holiday-access' },
  deductions: { href: '/staff/records/deductions' },
  payslip: { href: '/staff/payslip' },
  payroll: { href: '/staff/records/payroll' },
  job_offers: { href: '/staff/jobs' },
  hr_rules: { href: '/staff/records/hr-rules' },
  kpi: { href: '/staff/records/kpi' },
  audit_log: { href: '/staff/records/audit-log' },
  reports: { href: '/staff/records/reports-employees' },
  commissions: { href: '/staff/records/commissions' },
  financial_system: { href: '/staff/records/financial-summary' },
};
/** Same page, different screen: the Inbox section's Urgent calls item shares the inbox page key. */
const PATH_TARGETS: Record<string, Target> = {
  '/admin/urgent-calls': { href: '/staff/records/urgent-calls' },
};

/** True when the app has a screen for this website page. */
export const hasAppScreen = (page: string) => page in TARGETS;

export interface NavItem {
  path: string;
  label: string;
  short: string;
  icon: IconName;
  target: Target;
}
export interface NavSection {
  id: string;
  label: string;
  items: NavItem[];
}

/** The website's label for this person (My Reservations, Team Reservations, Clock-ins…). */
function labelFor(item: { label: string; agentLabel?: string; managerLabel?: string; adminLabel?: string }, user: StaffUser): string {
  if (user.role === 'admin' && item.adminLabel) return item.adminLabel;
  return item.label;
}

const toItem = (raw: { path: string; page: string; label: string; icon: string; shortLabel?: string; adminLabel?: string }, user: StaffUser): NavItem => ({
  path: raw.path,
  label: labelFor(raw, user),
  short: raw.shortLabel ?? labelFor(raw, user),
  icon: ICONS[raw.icon] ?? 'ellipse-outline',
  target: PATH_TARGETS[raw.path] ?? TARGETS[raw.page]!,
});

/** The website side menu for this person: same sections, same pages, same order. */
export function pmsMenu(user: StaffUser | null | undefined): NavSection[] {
  if (!user || user.role === 'owner') return [];
  const can = (page: string) => hasAppScreen(page) && canOpenPage(user, page);
  return (visibleNavSections(can, user.role, Boolean(customPageAccess(user))) as { id: string; label: string; items: Parameters<typeof toItem>[0][] }[]).map((s) => ({
    id: s.id,
    label: s.label,
    items: s.items.map((i) => toItem(i, user)),
  }));
}

/** The website phone dock for this person: up to four pages (with an app screen), then Menu. */
export function pmsDock(user: StaffUser | null | undefined): NavItem[] {
  if (!user || user.role === 'owner') return [];
  const can = (page: string) => hasAppScreen(page) && canOpenPage(user, page);
  return (dockItems(can, user.role, Boolean(customPageAccess(user))) as Parameters<typeof toItem>[0][]).map((i) => toItem(i, user));
}
