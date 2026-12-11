/**
 * The PMS menu: sections, pages and labels, shared by the website (components/layout/Sidebar.jsx, MobileDock.jsx)
 * and the mobile app (Mobile, imported as @pms/navSections) so both always show the same pages to the same people.
 * Icons are lucide icon names; each side maps them to its own icon set.
 */
export const NAV_SECTIONS = [
  {
    id: 'overview',
    label: 'Overview',
    items: [
      { path: '/admin/dashboard', label: 'Dashboard', icon: 'LayoutDashboard', page: 'dashboard' },
      { path: '/admin/kpi', label: 'KPI', icon: 'Target', page: 'kpi' },
      { path: '/admin/audit', label: 'Audit Log', icon: 'ClipboardList', page: 'audit_log' },
      { path: '/admin/website', label: 'Website & app', icon: 'Globe', page: 'website' },
    ],
  },
  {
    id: 'crm',
    label: 'Inbox & CRM',
    items: [
      { path: '/admin/inbox', label: 'Live Inbox', icon: 'MessageSquareText', page: 'inbox', badge: 'inbox_needs_reply' },
      { path: '/admin/mail', label: 'Mail', icon: 'Mail', page: 'mail', badge: 'mail_unread' },
      { path: '/admin/urgent-calls', label: 'Urgent calls', icon: 'PhoneCall', page: 'inbox' },
      { path: '/admin/leads', label: 'Leads & Pipeline', icon: 'Target', page: 'leads' },
      { path: '/admin/inbox-analytics', label: 'Inbox Analytics', icon: 'BarChart3', page: 'inbox_analytics' },
      { path: '/admin/inbox-settings', label: 'Inbox Settings', icon: 'Sliders', page: 'inbox_settings' },
      // Test stage: CEO only until it goes live on Instagram and Messenger.
      { path: '/admin/chatbot', label: 'Chatbot (test)', icon: 'Bot', page: 'chatbot_test', roles: ['admin'] },
    ],
  },
  {
    id: 'inventory',
    label: 'Inventory',
    items: [
      { path: '/admin/units', label: 'Units', icon: 'Building2', page: 'units' },
      { path: '/admin/projects', label: 'Destinations', icon: 'Building', page: 'projects' },
      { path: '/admin/acquisition', label: 'Owner leads', icon: 'Briefcase', page: 'acquisition' },
      { path: '/admin/owner-statement', label: 'Owner Statement', icon: 'FileBarChart2', page: 'owner_statement' },
      { path: '/admin/owner/blocks', label: 'Owner blocks', icon: 'CalendarDays', page: 'owner_blocks', roles: ['owners_relations'] },
      { path: '/admin/users', label: 'Owners', icon: 'UserCircle', page: 'owners', roles: ['unit_acquisition_manager'] },
      { path: '/admin/owner-comments', label: 'Owner comments', icon: 'MessageSquareText', page: 'owner_comments', badge: 'owner_comments_unread' },
      { path: '/admin/damage-reports', label: 'Damage reports', icon: 'ShieldAlert', page: 'damage_reports', roles: ['owners_relations'] },
    ],
  },
  {
    id: 'bookings',
    label: 'Bookings',
    items: [
      { path: '/admin/reservations', label: 'Reservations', icon: 'CalendarDays', page: 'reservations', agentLabel: 'My Reservations', managerLabel: 'Team Reservations' },
      { path: '/admin/website-bookings', label: 'Online requests', icon: 'Globe', page: 'website_bookings', badge: 'website_pending' },
      { path: '/admin/schedule', label: 'Schedule', icon: 'CalendarRange', page: 'schedule' },
    ],
  },
  {
    id: 'operations',
    label: 'Operations',
    items: [
      { path: '/admin/operations', label: 'Operations', icon: 'KeyRound', page: 'operations' },
      { path: '/admin/petty-cash', label: 'Petty Cash', icon: 'Wallet', page: 'petty_cash', roles: ['operations_supervisor'] },
    ],
  },
  {
    id: 'finance',
    label: 'Finance',
    items: [
      { path: '/admin/financial-system', label: 'Financial System', icon: 'Landmark', page: 'financial_system' },
      { path: '/admin/reports', label: 'Reports', icon: 'FileBarChart2', page: 'reports', roles: ['admin'] },
      { path: '/admin/commissions', label: 'Commissions', icon: 'BadgeDollarSign', page: 'commissions', agentLabel: 'My Profit', managerLabel: 'Team profit' },
      { path: '/admin/promo-codes', label: 'Promo Codes', icon: 'Tag', page: 'promo_codes' },
    ],
  },
  {
    id: 'hr',
    label: 'HR',
    items: [
      { path: '/admin/clock', label: 'Clock in', adminLabel: 'Clock-ins', icon: 'Fingerprint', page: 'clock_in' },
      { path: '/admin/users', label: 'User Management', icon: 'Users', page: 'users' },
      { path: '/admin/attendance', label: 'Attendance', icon: 'Clock', page: 'attendance' },
      { path: '/admin/requests', label: 'Requests', icon: 'Inbox', page: 'requests', badge: 'requests_pending', agentLabel: 'My requests' },
      { path: '/admin/holiday-access', label: 'Holidays access', icon: 'ShieldCheck', page: 'holiday_access' },
      { path: '/admin/deductions', label: 'Deductions/Bonus', icon: 'MinusCircle', page: 'deductions' },
      { path: '/admin/hr-rules', label: 'HR rules', icon: 'Sliders', page: 'hr_rules' },
      { path: '/admin/payslip', label: 'Payslip', icon: 'Receipt', page: 'payslip', excludeRoles: ['admin'] },
      { path: '/admin/payroll', label: 'Payrolls', icon: 'Wallet', page: 'payroll' },
      { path: '/admin/job-offers', label: 'Job posts', icon: 'ClipboardList', page: 'job_offers', badge: 'job_pending' },
    ],
  },
];

export function visibleNavSections(canAccess, role, customAccess = false) {
  // With per-user page access the page list decides, not the role; each link is shown once.
  const seen = new Set();
  return NAV_SECTIONS.map((section) => ({
    ...section,
    items: section.items.filter((item) => {
      if (!canAccess(item.page)) return false;
      if (item.excludeRoles && item.excludeRoles.includes(role)) return false;
      if (!customAccess) return !item.roles || item.roles.includes(role);
      if (seen.has(item.path)) return false;
      seen.add(item.path);
      return true;
    }),
  })).filter((section) => section.items.length);
}

/** Short labels for the phone dock (bottom bar). */
export const DOCK_SHORT_LABEL = {
  '/admin/clock': 'Clock in',
  '/admin/dashboard': 'Home',
  '/admin/inbox': 'Inbox',
  '/admin/reservations': 'Bookings',
  '/admin/schedule': 'Schedule',
  '/admin/operations': 'Ops',
  '/admin/attendance': 'Attendance',
  '/admin/requests': 'Requests',
  '/admin/financial-system': 'Finance',
  '/admin/units': 'Units',
  '/admin/payslip': 'Payslip',
};

/** The phone dock: the first four of these a person may open, then Menu. */
export const DOCK_PRIORITY = [
  '/admin/clock',
  '/admin/dashboard',
  '/admin/inbox',
  '/admin/reservations',
  '/admin/schedule',
  '/admin/operations',
  '/admin/attendance',
  '/admin/requests',
  '/admin/financial-system',
  '/admin/units',
  '/admin/payslip',
];

/** The dock items for a person: up to four menu items in DOCK_PRIORITY order, with their short label. */
export function dockItems(canAccess, role, customAccess = false) {
  const items = visibleNavSections(canAccess, role, customAccess).flatMap((section) => section.items);
  const byPath = new Map(items.map((item) => [item.path, item]));
  return DOCK_PRIORITY.map((path) => byPath.get(path))
    .filter(Boolean)
    .slice(0, 4)
    .map((item) => ({ ...item, shortLabel: role === 'admin' && item.adminLabel ? item.adminLabel : DOCK_SHORT_LABEL[item.path] || item.label }));
}
