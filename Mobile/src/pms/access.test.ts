import type { StaffUser } from '@/api/endpoints/staff';
import { APP_PMS_PAGES, canOpenPage, canPublishUnits, canRunCheckins, canSeeDashboardStats, canWritePage, modulePages, staffTabs, visibleModules } from './access';

const user = (role: string, extra: Partial<StaffUser> = {}): StaffUser => ({ id: 1, username: 'u', email: 'u@soul.co', full_name: 'U', role, ...extra });
const keys = (u: StaffUser) => visibleModules(u).map((m) => m.key);

describe('mobile PMS modules from the shared web permissions', () => {
  it('admin sees every module and all five tabs', () => {
    expect(keys(user('admin'))).toEqual(['dashboard', 'inbox', 'crm', 'inventory', 'bookings', 'operations', 'promo_codes', 'hr', 'management']);
    expect(staffTabs(user('admin'))).toEqual(['dashboard', 'inbox', 'bookings', 'operations', 'more']);
  });

  it('operations follows its web role: inbox, own Mail, units, bookings, operations, own HR pages; no leads or promo codes', () => {
    expect(keys(user('operations'))).toEqual(['dashboard', 'inbox', 'crm', 'inventory', 'bookings', 'operations', 'hr', 'management']);
    expect(staffTabs(user('operations'))).toEqual(['dashboard', 'inbox', 'bookings', 'operations', 'more']);
  });

  it('hides tabs a role cannot use', () => {
    expect(keys(user('web_developer'))).toEqual(['dashboard', 'crm', 'hr', 'management']);
    expect(staffTabs(user('web_developer'))).toEqual(['dashboard', 'more']);
  });

  it('owner sees none', () => {
    expect(visibleModules(user('owner'))).toEqual([]);
    expect(staffTabs(user('owner'))).toEqual([]);
    expect(canOpenPage(user('owner'), 'owner_statement')).toBe(false);
  });

  it('only the owner’s list of pages exists in the app, even for the CEO and even by direct link', () => {
    const removed = ['website', 'inbox_settings', 'chatbot_test', 'owner_blocks', 'owners', 'damage_reports', 'petty_cash', 'financial_system', 'reports', 'commissions', 'hr_rules', 'payslip'];
    for (const page of removed) {
      expect(APP_PMS_PAGES.has(page)).toBe(false);
      expect(canOpenPage(user('admin'), page)).toBe(false);
    }
    expect(modulePages(user('admin'), 'management')).toEqual(['kpi', 'audit_log']);
    expect(modulePages(user('admin'), 'hr')).toEqual(['clock_in', 'users', 'attendance', 'requests', 'holiday_access', 'deductions', 'payroll', 'job_offers']);
    expect(modulePages(user('owner'), 'management')).toEqual([]);
  });

  it('a user with a custom page_access follows it', () => {
    const custom = user('operations', { page_access: { reservations: { level: 'read' } } });
    // Mail is every staff member's own mailbox, so it stays open whatever the custom map says.
    expect(keys(custom)).toEqual(['dashboard', 'crm', 'bookings', 'hr']);
    expect(modulePages(custom, 'crm')).toEqual(['mail']);
    expect(modulePages(custom, 'bookings')).toEqual(['reservations']);
    expect(modulePages(custom, 'hr')).toEqual(['clock_in']);
  });

  it('nobody signed in sees nothing', () => {
    expect(visibleModules(null)).toEqual([]);
  });

  it('write access: role users follow their page list; a custom map needs level write', () => {
    expect(canWritePage(user('reservations'), 'inbox')).toBe(true);
    expect(canWritePage(user('operations', { page_access: { inbox: { level: 'read' } } }), 'inbox')).toBe(false);
    expect(canWritePage(user('operations', { page_access: { inbox: { level: 'write' } } }), 'inbox')).toBe(true);
    expect(canWritePage(user('owner'), 'inbox')).toBe(false);
    expect(canWritePage(null, 'inbox')).toBe(false);
  });

  it('publishing units uses the website rule (marketing can view but not manage)', () => {
    expect(canPublishUnits(user('admin'))).toBe(true);
    expect(canPublishUnits(user('operations'))).toBe(true);
    expect(canPublishUnits(user('marketing_pr'))).toBe(false);
    expect(canOpenPage(user('marketing_pr'), 'units')).toBe(true);
    expect(canPublishUnits(user('operations', { page_access: { units: { level: 'read' } } }))).toBe(false);
  });

  it('check-in and check-out only for operations roles (or a custom write grant on ops check-ins)', () => {
    expect(canRunCheckins(user('operations'))).toBe(true);
    expect(canRunCheckins(user('operations_supervisor'))).toBe(true);
    expect(canRunCheckins(user('admin'))).toBe(true);
    expect(canRunCheckins(user('reservations'))).toBe(false);
    expect(canRunCheckins(user('reservations', { page_access: { ops_checkins: { level: 'write' } } }))).toBe(true);
    expect(canRunCheckins(user('operations', { page_access: { ops_checkins: { level: 'read' } } }))).toBe(false);
  });

  it('the full dashboard follows the Dashboard page (CEO, or a custom grant), like the website', () => {
    expect(canSeeDashboardStats(user('admin'))).toBe(true);
    expect(canSeeDashboardStats(user('reservations'))).toBe(false);
    expect(canSeeDashboardStats(user('operations', { page_access: { dashboard: { level: 'read' } } }))).toBe(true);
    expect(canSeeDashboardStats(user('owner'))).toBe(false);
  });

  it('modules follow the website sidebar sections, limited to the app’s pages', () => {
    expect(modulePages(user('admin'), 'crm')).toEqual(['leads', 'inbox_analytics', 'mail']);
    expect(modulePages(user('admin'), 'inventory')).toEqual(['units', 'projects', 'acquisition', 'owner_statement', 'owner_comments']);
    expect(modulePages(user('admin'), 'bookings')).toEqual(['reservations', 'website_bookings', 'schedule']);
    expect(modulePages(user('owners_relations'), 'inventory')).toEqual(['units', 'owner_statement', 'owner_comments']);
    expect(keys(user('reservations_manager'))).toContain('crm');
    expect(modulePages(user('reservations'), 'crm')).toEqual(['mail']);
  });
});
