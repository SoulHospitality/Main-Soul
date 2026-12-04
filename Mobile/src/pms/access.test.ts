import type { StaffUser } from '@/api/endpoints/staff';
import { canOpenPage, canPublishUnits, canRunCheckins, canSeeDashboardStats, canWritePage, modulePages, staffTabs, visibleModules } from './access';

const user = (role: string, extra: Partial<StaffUser> = {}): StaffUser => ({ id: 1, username: 'u', email: 'u@soul.co', full_name: 'U', role, ...extra });
const keys = (u: StaffUser) => visibleModules(u).map((m) => m.key);

describe('mobile PMS modules from the shared web permissions', () => {
  it('admin sees every module and all five tabs', () => {
    expect(keys(user('admin'))).toEqual(['dashboard', 'inbox', 'crm', 'inventory', 'bookings', 'operations', 'promo_codes', 'hr', 'management']);
    expect(staffTabs(user('admin'))).toEqual(['dashboard', 'inbox', 'bookings', 'operations', 'more']);
  });

  it('operations follows its web role: inbox, units, bookings, operations, own HR pages; no CRM or promo codes', () => {
    expect(keys(user('operations'))).toEqual(['dashboard', 'inbox', 'inventory', 'bookings', 'operations', 'hr', 'management']);
    expect(staffTabs(user('operations'))).toEqual(['dashboard', 'inbox', 'bookings', 'operations', 'more']);
  });

  it('hides tabs a role cannot use', () => {
    expect(keys(user('web_developer'))).toEqual(['dashboard', 'hr', 'management']);
    expect(staffTabs(user('web_developer'))).toEqual(['dashboard', 'more']);
  });

  it('owner sees none', () => {
    expect(visibleModules(user('owner'))).toEqual([]);
    expect(staffTabs(user('owner'))).toEqual([]);
    expect(canOpenPage(user('owner'), 'owner_statement')).toBe(false);
  });

  it('HR rules are read in the app by the roles the website allows; Management holds KPI, audit, reports, commissions, finance', () => {
    expect(modulePages(user('admin'), 'hr')).toContain('hr_rules');
    expect(modulePages(user('operations'), 'hr')).not.toContain('hr_rules');
    expect(modulePages(user('admin'), 'management')).toEqual(['kpi', 'audit_log', 'reports', 'commissions', 'financial_system']);
    expect(modulePages(user('operations'), 'management')).not.toContain('financial_system');
    expect(modulePages(user('owner'), 'management')).toEqual([]);
  });

  it('a user with a custom page_access follows it', () => {
    const custom = user('operations', { page_access: { reservations: { level: 'read' } } });
    expect(keys(custom)).toEqual(['dashboard', 'bookings', 'hr']);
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

  it('modules follow the website sidebar sections (HR without HR rules / job offers)', () => {
    expect(modulePages(user('admin'), 'crm')).toEqual(['leads', 'inbox_analytics', 'inbox_settings']);
    expect(modulePages(user('admin'), 'inventory')).toEqual(['units', 'projects', 'acquisition', 'owner_statement', 'owner_blocks', 'owners', 'owner_comments', 'damage_reports']);
    expect(modulePages(user('admin'), 'bookings')).toEqual(['reservations', 'website_bookings', 'schedule']);
    expect(modulePages(user('owners_relations'), 'inventory')).toEqual(['units', 'owner_statement', 'owner_blocks', 'owner_comments', 'damage_reports']);
    expect(keys(user('reservations_manager'))).toContain('crm');
    expect(keys(user('reservations'))).not.toContain('crm');
  });
});
