/**
 * The website PMS pages that the app shows as a list + full record (plus their main actions), one entry per
 * website page. Each entry names the website page key (permissions), the existing endpoint it reads, and the
 * actions the website offers there through existing endpoints. The server authorises every call.
 * Pages with bigger desktop tools keep an "Open on the website" link for anything not listed here.
 */
import type { StaffUser } from '@/api/endpoints/staff';
import type { IconName } from '@/components/ui';
import { canHandleWebsiteBookings, canEditStaffCompensation } from '@pms/permissions';
import { canOpenPage, canWritePage, type ModuleKey } from './access';

export type Row = Record<string, unknown>;

export interface RecordAction {
  key: string;
  label: string;
  /** Ask for text first (required when `required`). */
  input?: { label: string; required?: boolean };
  confirm: (r: Row) => string;
  destructive?: boolean;
  /** Shown when the person may do it and the record is in the right state. The server still decides. */
  when: (r: Row, user: StaffUser | null) => boolean;
  request: (r: Row, text: string) => { method: 'post' | 'patch' | 'put'; url: string; body: object };
}

export interface RecordPage {
  key: string;
  module: ModuleKey;
  title: string;
  icon: IconName;
  /** Website page key (Client/src/admin/utils/pageCatalog.js). */
  page: string;
  /** GET path under /api; `object` pages show one record (settings, analytics). */
  path: string;
  params?: Record<string, string>;
  object?: boolean;
  /** Website path under /admin for the full desktop tools. */
  web: string;
  idOf?: (r: Row) => string;
  title_: (r: Row) => string;
  subtitle: (r: Row) => string;
  status?: (r: Row) => string | null;
  actions?: RecordAction[];
}

const s = (v: unknown) => (v === null || v === undefined ? '' : String(v));
const first = (r: Row, ...keys: string[]) => keys.map((k) => s(r[k])).find(Boolean) ?? '';
const join = (...parts: string[]) => parts.filter(Boolean).join(' · ');
const d10 = (v: unknown) => s(v).slice(0, 10);

/** Unwraps the list shapes the PMS uses: [..], {items}, {rows}, {data: [..]}, {data: {items}}. */
export function rowsOf(data: unknown): Row[] {
  if (Array.isArray(data)) return data as Row[];
  const o = (data ?? {}) as Record<string, unknown>;
  for (const k of ['items', 'rows', 'leads', 'calls', 'comments', 'blocks', 'staff', 'records']) if (Array.isArray(o[k])) return o[k] as Row[];
  if (o.data) return rowsOf(o.data);
  return [];
}

export const RECORD_PAGES: RecordPage[] = [
  // ---- Inbox & CRM ----
  {
    key: 'urgent-calls',
    module: 'crm',
    title: 'Urgent calls',
    icon: 'call-outline',
    page: 'inbox',
    path: '/pms/inbox/urgent-calls',
    web: 'urgent-calls',
    title_: (r) => first(r, 'customer_name', 'name', 'phone') || `Call #${s(r.id)}`,
    subtitle: (r) => join(first(r, 'phone'), first(r, 'reason', 'notes', 'topic')),
    status: (r) => s(r.status),
    actions: [
      {
        key: 'called',
        label: 'Mark as called',
        input: { label: 'Notes (optional)' },
        confirm: () => 'Mark this call as called?',
        when: (r, u) => r.status === 'open' && canWritePage(u, 'inbox'),
        request: (r, text) => ({ method: 'patch', url: `/pms/inbox/urgent-calls/${s(r.id)}`, body: { status: 'called', ...(text ? { notes: text } : {}) } }),
      },
      {
        key: 'done',
        label: 'Mark as done',
        input: { label: 'Outcome (optional)' },
        confirm: () => 'Mark this call as done?',
        when: (r, u) => r.status !== 'done' && canWritePage(u, 'inbox'),
        request: (r, text) => ({ method: 'patch', url: `/pms/inbox/urgent-calls/${s(r.id)}`, body: { status: 'done', ...(text ? { outcome: text } : {}) } }),
      },
    ],
  },
  { key: 'inbox-analytics', module: 'crm', title: 'Inbox analytics', icon: 'bar-chart-outline', page: 'inbox_analytics', path: '/pms/inbox/analytics', object: true, web: 'inbox-analytics', title_: () => 'Inbox analytics', subtitle: () => '' },
  { key: 'inbox-settings', module: 'crm', title: 'Inbox settings', icon: 'options-outline', page: 'inbox_settings', path: '/pms/inbox/admin/settings', object: true, web: 'inbox-settings', title_: () => 'Inbox settings', subtitle: () => '' },

  // ---- Inventory ----
  {
    key: 'destinations',
    module: 'inventory',
    title: 'Destinations',
    icon: 'map-outline',
    page: 'projects',
    path: '/projects/catalog',
    web: 'projects',
    title_: (r) => first(r, 'name', 'title'),
    subtitle: (r) => join(first(r, 'destination', 'area'), r.units_count != null ? `${s(r.units_count)} units` : ''),
  },
  {
    key: 'owner-leads',
    module: 'inventory',
    title: 'Owner leads',
    icon: 'briefcase-outline',
    page: 'acquisition',
    path: '/pms/acquisition-leads',
    web: 'acquisition',
    title_: (r) => first(r, 'owner_name', 'name', 'full_name') || `Lead #${s(r.id)}`,
    subtitle: (r) => join(first(r, 'phone', 'owner_phone'), first(r, 'project', 'compound', 'unit_title')),
    status: (r) => first(r, 'status', 'stage'),
    actions: (['signed', 'rejected', 'pending'] as const).map((st) => ({
      key: st,
      label: st === 'signed' ? 'Mark as signed' : st === 'rejected' ? 'Mark as rejected' : 'Back to pending',
      confirm: () => `Mark this owner lead as ${st}?`,
      destructive: st === 'rejected',
      when: (r: Row, u: StaffUser | null) => first(r, 'status', 'stage') !== st && canWritePage(u, 'acquisition'),
      request: (r: Row) => ({ method: 'patch' as const, url: `/pms/acquisition-leads/${s(r.id)}`, body: { status: st } }),
    })),
  },
  {
    key: 'owners',
    module: 'inventory',
    title: 'Owners',
    icon: 'person-circle-outline',
    page: 'owners',
    path: '/pms/users/owners',
    web: 'users',
    title_: (r) => first(r, 'full_name', 'username', 'email'),
    subtitle: (r) => join(first(r, 'email'), first(r, 'phone')),
  },
  {
    key: 'owner-comments',
    module: 'inventory',
    title: 'Owner comments',
    icon: 'chatbox-ellipses-outline',
    page: 'owner_comments',
    path: '/pms/owner-comments',
    web: 'owner-comments',
    title_: (r) => first(r, 'owner_name', 'subject', 'title') || `Comment #${s(r.id)}`,
    subtitle: (r) => join(first(r, 'unit_title', 'unit_number'), first(r, 'last_message', 'body', 'preview')),
    status: (r) => s(r.status),
    actions: [
      {
        key: 'reply',
        label: 'Reply',
        input: { label: 'Reply to the owner', required: true },
        confirm: () => 'Send this reply to the owner?',
        when: (_r, u) => canWritePage(u, 'owner_comments'),
        request: (r, text) => ({ method: 'post', url: `/pms/owner-comments/${s(r.id)}/reply`, body: { body: text } }),
      },
      {
        key: 'resolve',
        label: 'Mark as resolved',
        confirm: () => 'Mark this thread as resolved?',
        when: (r, u) => r.status !== 'resolved' && canWritePage(u, 'owner_comments'),
        request: (r) => ({ method: 'post', url: `/pms/owner-comments/${s(r.id)}/status`, body: { status: 'resolved' } }),
      },
      {
        key: 'reopen',
        label: 'Reopen',
        confirm: () => 'Reopen this thread?',
        when: (r, u) => r.status === 'resolved' && canWritePage(u, 'owner_comments'),
        request: (r) => ({ method: 'post', url: `/pms/owner-comments/${s(r.id)}/status`, body: { status: 'open' } }),
      },
    ],
  },
  {
    key: 'owner-blocks',
    module: 'inventory',
    title: 'Owner blocks',
    icon: 'calendar-clear-outline',
    page: 'owner_blocks',
    path: '/pms/owner/blocks',
    web: 'owner/blocks',
    title_: (r) => first(r, 'unit_title', 'unit_number', 'unit_name') || `Block #${s(r.id)}`,
    subtitle: (r) => join(`${d10(r.start_date ?? r.from_date ?? r.check_in)} → ${d10(r.end_date ?? r.to_date ?? r.check_out)}`, first(r, 'owner_name', 'reason')),
    status: (r) => first(r, 'status'),
  },
  {
    key: 'damage-reports',
    module: 'inventory',
    title: 'Damage reports',
    icon: 'shield-half-outline',
    page: 'damage_reports',
    path: '/pms/ops/insurance-damages',
    web: 'damage-reports',
    title_: (r) => first(r, 'guest_name') || `Booking #${s(r.id)}`,
    subtitle: (r) => join(first(r, 'unit_number', 'unit_title'), r.insurance_damage_amount != null ? `Damage EGP ${s(r.insurance_damage_amount)}` : ''),
    status: (r) => first(r, 'insurance_damage_share_status', 'insurance_refund_status'),
  },

  // ---- Bookings ----
  {
    key: 'website-requests',
    module: 'bookings',
    title: 'Website requests',
    icon: 'globe-outline',
    page: 'website_bookings',
    path: '/pms/website-bookings',
    web: 'website-bookings',
    title_: (r) => first(r, 'guest_name') || `Request #${s(r.id)}`,
    subtitle: (r) => join(first(r, 'unit_title', 'listing_title', 'listing_slug'), `${d10(r.checkin ?? r.check_in)} → ${d10(r.checkout ?? r.check_out)}`),
    status: (r) => s(r.status),
    actions: [
      {
        key: 'reject',
        label: 'Reject request',
        input: { label: 'Reason (sent to the team)', required: true },
        confirm: () => 'Reject this booking request? The dates are released.',
        destructive: true,
        when: (r, u) => (r.status === 'pending' || r.status === 'held') && canWritePage(u, 'website_bookings') && Boolean(canHandleWebsiteBookings(u)),
        request: (r, text) => ({ method: 'post', url: `/pms/website-bookings/${s(r.id)}/reject`, body: { reason: text } }),
      },
    ],
  },

  // ---- Operations (the website Operations page's other tabs) ----
  { key: 'checkins-history', module: 'operations', title: 'Check-ins history', icon: 'time-outline', page: 'ops_checkins', path: '/pms/ops/checkins-history', web: 'operations?tab=history', title_: (r) => first(r, 'guest_name') || `Booking #${s(r.id)}`, subtitle: (r) => join(first(r, 'unit_number', 'unit_title'), d10(r.check_in), first(r, 'ops_assignee_name')), status: (r) => (r.ops_handed_over ? 'handed_over' : s(r.status)) },
  { key: 'cleans-history', module: 'operations', title: 'Cleans history', icon: 'sparkles-outline', page: 'hk_today', path: '/pms/housekeeping/cleans-history', web: 'operations?tab=cleans-history', idOf: (r) => s(r.task_id ?? r.id), title_: (r) => first(r, 'unit_number', 'unit_title'), subtitle: (r) => join(d10(r.clean_date ?? r.ready_at), first(r, 'assignee_name')), status: (r) => first(r, 'task_status', 'status') },
  { key: 'ops-attendance', module: 'operations', title: 'Team attendance', icon: 'camera-outline', page: 'ops_team', path: '/pms/ops/attendance', web: 'operations?tab=attendance', title_: (r) => first(r, 'full_name', 'staff_name', 'name'), subtitle: (r) => join(d10(r.work_date ?? r.date), first(r, 'check_in', 'clock_in')), status: (r) => first(r, 'status') },
  { key: 'ops-performance', module: 'operations', title: 'Team performance', icon: 'trophy-outline', page: 'ops_team', path: '/pms/ops/performance', web: 'operations?tab=performance', title_: (r) => first(r, 'full_name', 'name', 'username'), subtitle: (r) => join(r.checkins != null ? `${s(r.checkins)} check-ins` : '', r.cleans != null ? `${s(r.cleans)} cleans` : '', r.score != null ? `Score ${s(r.score)}` : '') },
  { key: 'inspections', module: 'operations', title: 'New unit inspections', icon: 'clipboard-outline', page: 'unit_inspections', path: '/pms/ops/inspections', web: 'operations?tab=inspections', idOf: (r) => s(r.inspection_id ?? r.id ?? r.unit_id), title_: (r) => first(r, 'unit_number', 'unit_title', 'title'), subtitle: (r) => join(first(r, 'project', 'compound'), first(r, 'assignee_name')), status: (r) => first(r, 'status', 'inspection_status') },
  { key: 'petty-cash', module: 'operations', title: 'Petty cash', icon: 'wallet-outline', page: 'petty_cash', path: '/pms/petty-cash', web: 'petty-cash', title_: (r) => first(r, 'description', 'category', 'title') || `Entry #${s(r.id)}`, subtitle: (r) => join(r.amount != null ? `EGP ${s(r.amount)}` : '', d10(r.expense_date ?? r.date ?? r.created_at), first(r, 'created_by_name')), status: (r) => first(r, 'status') },

  // ---- HR ----
  {
    key: 'holiday-access',
    module: 'hr',
    title: 'Holiday access',
    icon: 'airplane-outline',
    page: 'holiday_access',
    path: '/pms/hr/holiday-access',
    web: 'holiday-access',
    title_: (r) => first(r, 'full_name', 'username'),
    subtitle: (r) => join(first(r, 'role'), r.leave_casual_days != null ? `Casual ${s(r.leave_casual_days)}` : '', r.leave_annual_days != null ? `Annual ${s(r.leave_annual_days)}` : ''),
    status: (r) => first(r, 'holiday_access'),
    actions: (['granted', 'denied', 'auto'] as const).map((v) => ({
      key: v,
      label: v === 'auto' ? 'Set to automatic' : v === 'granted' ? 'Grant holidays' : 'Deny holidays',
      confirm: (r: Row) => `${v === 'auto' ? 'Set holiday access to automatic' : v === 'granted' ? 'Grant holiday access' : 'Deny holiday access'} for ${first(r, 'full_name')}?`,
      destructive: v === 'denied',
      when: (r: Row, u: StaffUser | null) => r.holiday_access !== v && canWritePage(u, 'holiday_access') && Boolean(canEditStaffCompensation(u, r.id)),
      request: (r: Row) => ({ method: 'patch' as const, url: `/pms/hr/holiday-access/${s(r.id)}`, body: { holiday_access: v } }),
    })),
  },
  { key: 'deductions', module: 'hr', title: 'Deductions', icon: 'remove-circle-outline', page: 'deductions', path: '/pms/hr/salary-deductions', web: 'deductions', title_: (r) => first(r, 'full_name', 'staff_name'), subtitle: (r) => join(r.amount != null ? `EGP ${s(r.amount)}` : '', d10(r.deduction_date ?? r.date), first(r, 'reason', 'type')), status: (r) => first(r, 'status') },
  { key: 'bonuses', module: 'hr', title: 'Bonuses', icon: 'add-circle-outline', page: 'deductions', path: '/pms/hr/salary-bonuses', web: 'deductions', title_: (r) => first(r, 'full_name', 'staff_name'), subtitle: (r) => join(r.amount != null ? `EGP ${s(r.amount)}` : '', d10(r.bonus_date ?? r.date ?? r.created_at), first(r, 'reason', 'note')) },
  { key: 'payroll', module: 'hr', title: 'Payroll', icon: 'cash-outline', page: 'payroll', path: '/pms/hr/payroll', web: 'payroll', idOf: (r) => s(r.staff_user_id ?? r.id), title_: (r) => first(r, 'full_name', 'staff_name'), subtitle: (r) => join(r.net_pay != null ? `Net EGP ${s(r.net_pay)}` : '', first(r, 'role')), status: (r) => first(r, 'status') },
];

/** Website pages kept on the website (desktop editors, uploads, passkeys), opened in the browser. */
export const WEBSITE_ONLY: { module: ModuleKey; page: string; title: string; path: string; icon: IconName; why: string }[] = [
  { module: 'inventory', page: 'owner_statement', title: 'Owner statement', path: 'owner-statement', icon: 'document-attach-outline', why: 'Monthly statements and exports' },
  { module: 'bookings', page: 'reservations', title: 'New or edited reservation', path: 'reservations', icon: 'create-outline', why: 'Full booking form, moves and cancellations with refunds' },
  { module: 'crm', page: 'inbox', title: 'Chatbot test', path: 'chatbot', icon: 'hardware-chip-outline', why: 'CEO testing tool' },
  { module: 'hr', page: 'clock_in', title: 'Clock in / out', path: 'clock', icon: 'finger-print-outline', why: 'Uses your passkey and location' },
];

export function recordPagesFor(user: StaffUser | null | undefined, module: ModuleKey): RecordPage[] {
  return RECORD_PAGES.filter((p) => p.module === module && canOpenPage(user, p.page));
}

export function websiteOnlyFor(user: StaffUser | null | undefined, module: ModuleKey) {
  return WEBSITE_ONLY.filter((w) => w.module === module && canOpenPage(user, w.page) && (w.path !== 'chatbot' || user?.role === 'admin'));
}

/** Field names never shown in a record view. */
export const HIDDEN_FIELD = /password|token|hash|secret|passkey|credential|page_access/i;
