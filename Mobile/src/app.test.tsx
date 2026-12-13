import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import MockAdapter from 'axios-mock-adapter';
import { renderRouter } from 'expo-router/testing-library';
import { api, setRequestLogger } from '@/api/client';
import { useSession } from '@/auth/session-store';
import { signOut } from '@/auth/session-service';
import { tokenStorage } from '@/auth/token-storage';
import { pmsDock, pmsMenu } from '@/pms/nav';
import { APP } from '@/test-utils/routes';

const mockStore = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'x',
  getItemAsync: jest.fn(async (k: string) => mockStore.get(k) ?? null),
  setItemAsync: jest.fn(async (k: string, v: string) => void mockStore.set(k, v)),
  deleteItemAsync: jest.fn(async (k: string) => void mockStore.delete(k)),
}));
jest.mock('socket.io-client', () => ({
  io: () => {
    const s = { on: () => s, off: () => s, connect: () => s, disconnect: () => s, removeAllListeners: () => s, emit: () => s };
    return s;
  },
}));

const staff = { id: 7, username: 'amira', email: 'a@soul.co', full_name: 'Amira Hesham', role: 'reservations', is_first_login: 0, page_access: null };
let http: MockAdapter;

beforeAll(() => setRequestLogger(null));
beforeEach(async () => {
  tokenStorage.setPersistSession(true);
  await tokenStorage.clearCredentials();
  mockStore.clear();
  http = new MockAdapter(api);
  useSession.setState(useSession.getInitialState());
});
afterEach(() => http.restore());



async function startSignedInStaff(user: object = staff, initialUrl = '/staff') {
  mockStore.set('soul.mode', 'staff');
  mockStore.set('soul.staff.token', 'st-1');
  http.onGet('/staff/auth/me').reply(200, { user });
  await renderRouter(APP, { initialUrl });
}

describe('navigation', () => {
  it('first launch opens straight into the guest home; Profile → Sign in is the one sign-in for guests and staff', async () => {
    await renderRouter(APP, { initialUrl: '/' });
    await waitFor(() => expect(screen).toHavePathname('/guest'));
    expect(await screen.findByRole('button', { name: 'Search Properties' })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('tab', { name: 'Profile' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(screen).toHavePathname('/sign-in'));
  });

  it('a signed-in staff member still opens straight into the PMS', async () => {
    mockStore.set('soul.mode', 'staff');
    mockStore.set('soul.staff.token', 'st-1');
    http.onGet('/staff/auth/me').reply(200, { user: staff });
    await renderRouter(APP, { initialUrl: '/' });
    await waitFor(() => expect(screen).toHavePathname('/staff'));
  });

  it('guests browse without signing in, and Bookings asks them to sign in', async () => {
    await renderRouter(APP, { initialUrl: '/guest/explore' });
    await waitFor(() => expect(screen).toHavePathname('/guest/explore'));
    await fireEvent.press(screen.getByRole('tab', { name: 'Bookings' }));
    await waitFor(() => expect(screen).toHavePathname('/guest/bookings'));
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeOnTheScreen();
  });

  it('staff routes redirect to the one sign-in when signed out', async () => {
    await renderRouter(APP, { initialUrl: '/staff' });
    await waitFor(() => expect(screen).toHavePathname('/sign-in'));
  });

  it('owner cannot enter staff tabs', async () => {
    await renderRouter(APP, { initialUrl: '/staff-sign-in' });
    http.onPost('/staff/auth/login').reply(200, { token: 'own', user: { ...staff, role: 'owner' }, forcePasswordChange: false });
    await waitFor(() => expect(screen.getByLabelText('Email or Username')).toBeOnTheScreen());
    await fireEvent.changeText(screen.getByLabelText('Email or Username'), '01000000000');
    await fireEvent.changeText(screen.getByLabelText('Password'), 'pw');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(screen.getByText(/Owner accounts can't use the staff app/)).toBeOnTheScreen());
    expect(screen).toHavePathname('/sign-in');
    expect(mockStore.has('soul.staff.token')).toBe(false);
  });

  it('one sign-in: Profile has no separate staff sign-in, and Remember me works from the form', async () => {
    await renderRouter(APP, { initialUrl: '/guest/profile' });
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeOnTheScreen();
    expect(screen.queryByText('Staff sign-in')).toBeNull();
    expect(screen.queryByText(/Part of the Soul Hospitality team/)).toBeNull();

    http.onPost('/staff/auth/login').reply(200, { token: 'st-9', user: staff, forcePasswordChange: false });
    await renderRouter(APP, { initialUrl: '/sign-in' });
    const box = await screen.findByRole('checkbox', { name: 'Remember me' });
    expect(box).toBeChecked();
    await fireEvent.press(box);
    expect(screen.getByRole('checkbox', { name: 'Remember me' })).not.toBeChecked();
    await fireEvent.changeText(screen.getByLabelText('Email or Username'), 'amira');
    await fireEvent.changeText(screen.getByLabelText('Password'), 'pw');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(screen).toHavePathname('/staff'));
    expect(mockStore.has('soul.staff.token')).toBe(false); // this run only
    expect(mockStore.get('soul.remember')).toBe('0');
  });

  it('Remember me fills in the last email or Staff ID', async () => {
    mockStore.set('soul.remember', '1');
    mockStore.set('soul.last.identity', 'amira');
    await renderRouter(APP, { initialUrl: '/sign-in' });
    await waitFor(() => expect(screen.getByLabelText('Email or Username')).toHaveDisplayValue('amira'));
    expect(screen.getByRole('checkbox', { name: 'Remember me' })).toBeChecked();
  });

  it('a signed-in staff member lands on the dashboard with their tabs', async () => {
    await startSignedInStaff();
    await waitFor(() => expect(screen).toHavePathname('/staff'));
    expect(await screen.findByText(/Welcome back, Amira/)).toBeOnTheScreen();
    // The website PMS dock for reservations: Clock in, Inbox, Bookings, Schedule, then Menu.
    for (const item of pmsDock(staff)) expect(screen.getByRole('tab', { name: item.short })).toBeOnTheScreen();
    expect(pmsDock(staff).map((i) => i.short)).toEqual(['Clock in', 'Inbox', 'Bookings', 'Schedule']);
    expect(screen.getByRole('button', { name: 'Menu' })).toBeOnTheScreen();
  });

  it('the tab set follows the role', async () => {
    await startSignedInStaff({ ...staff, role: 'web_developer' });
    await waitFor(() => expect(screen).toHavePathname('/staff'));
    const dev = { ...staff, role: 'web_developer' };
    expect(await screen.findByRole('button', { name: 'Menu' })).toBeOnTheScreen();
    for (const item of pmsDock(dev)) expect(screen.getByRole('tab', { name: item.short })).toBeOnTheScreen();
    expect(screen.queryByRole('tab', { name: 'Bookings' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Ops' })).toBeNull();
  });

  it('423 routes to change-password', async () => {
    await startSignedInStaff({ ...staff, is_first_login: 1 }, '/staff/more');
    await waitFor(() => expect(screen).toHavePathname('/change-password'));
    expect(screen.queryByRole('tab', { name: 'More' })).toBeNull();
  });

  it('session expiry returns to sign-in with the message', async () => {
    await startSignedInStaff();
    await waitFor(() => expect(screen).toHavePathname('/staff'));
    await act(() => signOut('expired'));
    await waitFor(() => expect(screen).toHavePathname('/sign-in'));
    expect(screen.getByText(/Your session ended/)).toBeOnTheScreen();
  });

  it('the menu lists every page the role may open, as the website sidebar does', async () => {
    const ops = { ...staff, role: 'operations' };
    await startSignedInStaff(ops);
    await fireEvent.press(await screen.findByRole('button', { name: 'Menu' }));
    for (const section of pmsMenu(ops)) for (const item of section.items) expect(await screen.findByRole('link', { name: item.label })).toBeOnTheScreen();
    expect(screen.queryByRole('link', { name: 'Promo Codes' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Leads & Pipeline' })).toBeNull();
  });

  it('every menu and dock item opens an app screen, never the website', () => {
    for (const role of ['admin', 'reservations', 'operations', 'hr', 'owners_relations', 'unit_acquisition_manager']) {
      const u = { ...staff, role };
      const items = [...pmsMenu(u).flatMap((s) => s.items), ...pmsDock(u)];
      for (const item of items) expect(String(item.target.href)).toMatch(/^\/staff/);
    }
    const ceo = pmsMenu({ ...staff, role: 'admin' }).flatMap((s) => s.items);
    const hrefOf = (label: string) => ceo.find((i) => i.label === label)?.target.href;
    expect(hrefOf('User Management')).toBe('/staff/users');
    expect(hrefOf('Job posts')).toBe('/staff/jobs');
    expect(hrefOf('Owner Statement')).toBe('/staff/owner-statement');
    expect(hrefOf('KPI')).toBe('/staff/records/kpi');
    expect(hrefOf('Audit Log')).toBe('/staff/records/audit-log');
    expect(ceo.find((i) => i.label === 'Website & app')).toBeUndefined();
    for (const gone of ['Owners', 'Owner blocks', 'Damage reports', 'Petty Cash', 'Financial System', 'Reports', 'Commissions', 'HR rules', 'Payslip', 'Inbox Settings', 'Website & app']) {
      expect(ceo.find((i) => i.label === gone)).toBeUndefined();
    }
  });

  it('User Management lists staff accounts and opens one', async () => {
    http.onGet('/pms/users').reply(200, [
      { id: 3, username: 'omar', full_name: 'Omar Hassan', role: 'reservations', is_active: 1, email: 'o@soul.co', staff_code: 'S3', hire_date: '2025-03-01' },
      { id: 4, username: 'own', full_name: 'Owner Person', role: 'owner', is_active: 1, email: null, staff_code: null },
    ]);
    await startSignedInStaff({ ...staff, role: 'admin' }, '/staff/users');
    expect(await screen.findByText('Omar Hassan')).toBeOnTheScreen();
    expect(screen.queryByText('Owner Person')).toBeNull();
    await fireEvent.press(screen.getByText('Omar Hassan'));
    expect(await screen.findByText('Hiring date')).toBeOnTheScreen();
    expect(screen.getByText('1 Mar 2025')).toBeOnTheScreen();
  });

  it('Job posts: a name and a description, and Copy link shares the job’s careers link', async () => {
    const { Share } = jest.requireActual<typeof import('react-native')>('react-native');
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction', activityType: undefined });
    http.onGet('/recruitment/summary').reply(200, { openJobs: 1, pendingApplications: 0, totalApplications: 0 });
    http.onGet('/recruitment/jobs/manage').reply(200, {
      items: [{ id: 'job-uuid-1', title: 'Guest Relations', description: 'Welcome our guests.', is_open: true, application_count: 0, pending_count: 0 }],
    });
    let saved: unknown = null;
    http.onPost('/recruitment/jobs').reply((cfg) => {
      saved = JSON.parse(String(cfg.data));
      return [201, {}];
    });
    await startSignedInStaff({ ...staff, role: 'admin' }, '/staff/jobs');
    expect(await screen.findByText('Guest Relations')).toBeOnTheScreen();
    expect(screen.getByText('https://soulhospitality.co/careers/job-uuid-1')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Copy link' }));
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ message: 'https://soulhospitality.co/careers/job-uuid-1' }));

    await fireEvent.press(screen.getByRole('button', { name: 'New job post' }));
    expect(await screen.findByLabelText('Name *')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Department')).toBeNull();
    expect(screen.queryByLabelText('Requirements')).toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Name *'), 'Housekeeper');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText('Description *'), 'Keep our homes spotless.');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saved).toEqual({ title: 'Housekeeper', description: 'Keep our homes spotless.', is_open: true }));
    share.mockRestore();
  });

  it('a module the role cannot open shows no content', async () => {
    await startSignedInStaff({ ...staff, role: 'operations' }, '/staff/module/promo_codes');
    await waitFor(() => expect(screen).toHavePathname('/staff/module/promo_codes'));
    expect(await screen.findByText(/doesn't have access/)).toBeOnTheScreen();
  });
});
