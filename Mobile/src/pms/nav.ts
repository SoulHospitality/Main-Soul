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

/** Where each website PMS page opens in the app: a native screen, a record list, or the website (desktop tools). */
type Target = { href: Href } | { web: string };
const TARGETS: Record<string, Target> = {
  '/admin/dashboard': { href: '/staff' },
  '/admin/inbox': { href: '/staff/inbox' },
  '/admin/urgent-calls': { href: '/staff/records/urgent-calls' },
  '/admin/leads': { href: '/staff/crm' },
  '/admin/inbox-analytics': { href: '/staff/records/inbox-analytics' },
  '/admin/inbox-settings': { href: '/staff/records/inbox-settings' },
  '/admin/units': { href: '/staff/units' },
  '/admin/projects': { href: '/staff/records/destinations' },
  '/admin/acquisition': { href: '/staff/records/owner-leads' },
  '/admin/owner/blocks': { href: '/staff/records/owner-blocks' },
  '/admin/owner-comments': { href: '/staff/records/owner-comments' },
  '/admin/damage-reports': { href: '/staff/records/damage-reports' },
  '/admin/reservations': { href: '/staff/bookings' },
  '/admin/website-bookings': { href: '/staff/records/website-requests' },
  '/admin/schedule': { href: '/staff/schedule' },
  '/admin/operations': { href: '/staff/operations' },
  '/admin/petty-cash': { href: '/staff/records/petty-cash' },
  '/admin/promo-codes': { href: '/staff/promo' },
  '/admin/clock': { href: '/staff/clock' },
  '/admin/attendance': { href: '/staff/attendance' },
  '/admin/requests': { href: '/staff/requests' },
  '/admin/holiday-access': { href: '/staff/records/holiday-access' },
  '/admin/deductions': { href: '/staff/records/deductions' },
  '/admin/payslip': { href: '/staff/payslip' },
  '/admin/payroll': { href: '/staff/records/payroll' },
};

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

const toItem = (raw: { path: string; label: string; icon: string; shortLabel?: string; adminLabel?: string }, user: StaffUser): NavItem => ({
  path: raw.path,
  label: labelFor(raw, user),
  short: raw.shortLabel ?? labelFor(raw, user),
  icon: ICONS[raw.icon] ?? 'ellipse-outline',
  // Pages the app doesn't have (finance, HR rules, KPI…) open on the website.
  target: TARGETS[raw.path] ?? { web: raw.path.replace(/^\/admin\//, '') },
});

/** The website side menu for this person: same sections, same pages, same order. */
export function pmsMenu(user: StaffUser | null | undefined): NavSection[] {
  if (!user || user.role === 'owner') return [];
  const can = (page: string) => canOpenPage(user, page);
  return (visibleNavSections(can, user.role, Boolean(customPageAccess(user))) as { id: string; label: string; items: Parameters<typeof toItem>[0][] }[]).map((s) => ({
    id: s.id,
    label: s.label,
    items: s.items.map((i) => toItem(i, user)),
  }));
}

/** The website phone dock for this person: up to four pages, then Menu. */
export function pmsDock(user: StaffUser | null | undefined): NavItem[] {
  if (!user || user.role === 'owner') return [];
  const can = (page: string) => canOpenPage(user, page);
  return (dockItems(can, user.role, Boolean(customPageAccess(user))) as Parameters<typeof toItem>[0][]).map((i) => toItem(i, user));
}
