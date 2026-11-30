import type { StaffUser } from '@/api/endpoints/staff';
import { canOpenPage, MOBILE_MODULES, modulePages, staffTabs, visibleModules } from './access';

const user = (role: string, extra: Partial<StaffUser> = {}): StaffUser => ({ id: 1, username: 'u', email: 'u@soul.co', full_name: 'U', role, ...extra });
const keys = (u: StaffUser) => visibleModules(u).map((m) => m.key);

describe('mobile PMS modules from the shared web permissions', () => {
  it('admin sees every module and all five tabs', () => {
    expect(keys(user('admin'))).toEqual(['dashboard', 'inbox', 'crm', 'inventory', 'bookings', 'operations', 'promo_codes', 'hr']);
    expect(staffTabs(user('admin'))).toEqual(['dashboard', 'inbox', 'bookings', 'operations', 'more']);
  });

  it('operations follows its web role: inbox, units, bookings, operations, own HR pages; no CRM or promo codes', () => {
    expect(keys(user('operations'))).toEqual(['dashboard', 'inbox', 'inventory', 'bookings', 'operations', 'hr']);
    expect(staffTabs(user('operations'))).toEqual(['dashboard', 'inbox', 'bookings', 'operations', 'more']);
  });

  it('hides tabs a role cannot use', () => {
    expect(keys(user('web_developer'))).toEqual(['dashboard', 'hr']);
    expect(staffTabs(user('web_developer'))).toEqual(['dashboard', 'more']);
  });

  it('owner sees none', () => {
    expect(visibleModules(user('owner'))).toEqual([]);
    expect(staffTabs(user('owner'))).toEqual([]);
    expect(canOpenPage(user('owner'), 'owner_statement')).toBe(false);
  });

  it('HR never includes HR Rules or Job Offers, even for admin', () => {
    const hr = MOBILE_MODULES.find((m) => m.key === 'hr');
    expect(hr?.pages).not.toContain('hr_rules');
    expect(hr?.pages).not.toContain('job_offers');
    expect(modulePages(user('admin'), 'hr')).not.toEqual(expect.arrayContaining(['hr_rules']));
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
});
