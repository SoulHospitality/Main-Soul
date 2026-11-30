import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import MockAdapter from 'axios-mock-adapter';
import { renderRouter } from 'expo-router/testing-library';
import { api, setRequestLogger } from '@/api/client';
import { useSession } from '@/auth/session-store';
import { signOut } from '@/auth/session-service';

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
beforeEach(() => {
  mockStore.clear();
  http = new MockAdapter(api);
  useSession.setState(useSession.getInitialState());
});
afterEach(() => http.restore());

// The real route files, passed inline: renderRouter's appDir loader gives routes their own React copy in Jest.
/* eslint-disable @typescript-eslint/no-require-imports */
const ROUTES = {
  _layout: require('./app/_layout').default,
  index: require('./app/index').default,
  '(auth)/sign-in': require('./app/(auth)/sign-in').default,
  '(auth)/sign-up': require('./app/(auth)/sign-up').default,
  '(auth)/staff-sign-in': require('./app/(auth)/staff-sign-in').default,
  'change-password': require('./app/change-password').default,
  'guest/_layout': require('./app/guest/_layout').default,
  'guest/index': require('./app/guest/index').default,
  'guest/explore': require('./app/guest/explore').default,
  'guest/bookings': require('./app/guest/bookings').default,
  'guest/support': require('./app/guest/support').default,
  'guest/profile': require('./app/guest/profile').default,
  'staff/_layout': require('./app/staff/_layout').default,
  'staff/(tabs)/_layout': require('./app/staff/(tabs)/_layout').default,
  'staff/(tabs)/index': require('./app/staff/(tabs)/index').default,
  'staff/(tabs)/inbox': require('./app/staff/(tabs)/inbox').default,
  'staff/(tabs)/bookings': require('./app/staff/(tabs)/bookings').default,
  'staff/(tabs)/operations': require('./app/staff/(tabs)/operations').default,
  'staff/(tabs)/more': require('./app/staff/(tabs)/more').default,
  'staff/module/[key]': require('./app/staff/module/[key]').default,
};
/* eslint-enable @typescript-eslint/no-require-imports */
const APP = ROUTES;

async function startSignedInStaff(user: object = staff, initialUrl = '/staff') {
  mockStore.set('soul.mode', 'staff');
  mockStore.set('soul.staff.token', 'st-1');
  http.onGet('/staff/auth/me').reply(200, { user });
  await renderRouter(APP, { initialUrl });
}

describe('navigation', () => {
  it('first launch shows the welcome choice and leads to staff sign-in', async () => {
    await renderRouter(APP, { initialUrl: '/' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Explore stays' })).toBeOnTheScreen());
    await fireEvent.press(screen.getByRole('button', { name: 'Staff sign-in' }));
    await waitFor(() => expect(screen).toHavePathname('/staff-sign-in'));
  });

  it('guests browse without signing in, and Bookings asks them to sign in', async () => {
    await renderRouter(APP, { initialUrl: '/guest/explore' });
    await waitFor(() => expect(screen).toHavePathname('/guest/explore'));
    await fireEvent.press(screen.getByRole('tab', { name: 'Bookings' }));
    await waitFor(() => expect(screen).toHavePathname('/guest/bookings'));
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeOnTheScreen();
  });

  it('staff routes redirect to staff sign-in when signed out', async () => {
    await renderRouter(APP, { initialUrl: '/staff' });
    await waitFor(() => expect(screen).toHavePathname('/staff-sign-in'));
  });

  it('owner cannot enter staff tabs', async () => {
    await renderRouter(APP, { initialUrl: '/staff-sign-in' });
    http.onPost('/staff/auth/login').reply(200, { token: 'own', user: { ...staff, role: 'owner' }, forcePasswordChange: false });
    await waitFor(() => expect(screen.getByLabelText('Staff ID, username or email')).toBeOnTheScreen());
    await fireEvent.changeText(screen.getByLabelText('Staff ID, username or email'), '01000000000');
    await fireEvent.changeText(screen.getByLabelText('Password'), 'pw');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(screen.getByText(/Owner accounts can't use the staff app/)).toBeOnTheScreen());
    expect(screen).toHavePathname('/staff-sign-in');
    expect(mockStore.has('soul.staff.token')).toBe(false);
  });

  it('a signed-in staff member lands on the dashboard with their tabs', async () => {
    await startSignedInStaff();
    await waitFor(() => expect(screen).toHavePathname('/staff'));
    expect(await screen.findByText(/Amira/)).toBeOnTheScreen();
    expect(screen.getByRole('tab', { name: 'Dashboard' })).toBeSelected();
    expect(screen.getByRole('tab', { name: 'Inbox' })).toBeOnTheScreen();
    expect(screen.getByRole('tab', { name: 'More' })).toBeOnTheScreen();
  });

  it('the tab set follows the role', async () => {
    await startSignedInStaff({ ...staff, role: 'web_developer' });
    await waitFor(() => expect(screen).toHavePathname('/staff'));
    expect(await screen.findByRole('tab', { name: 'Dashboard' })).toBeOnTheScreen();
    expect(screen.queryByRole('tab', { name: 'Inbox' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Bookings' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Operations' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'More' })).toBeOnTheScreen();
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
    await waitFor(() => expect(screen).toHavePathname('/staff-sign-in'));
    expect(screen.getByText(/Your session ended/)).toBeOnTheScreen();
  });

  it('More lists only the modules the role may open', async () => {
    await startSignedInStaff({ ...staff, role: 'operations' });
    await fireEvent.press(await screen.findByRole('tab', { name: 'More' }));
    await waitFor(() => expect(screen).toHavePathname('/staff/more'));
    expect(await screen.findByRole('button', { name: 'Inventory' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'HR' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Promo codes' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'CRM' })).toBeNull();
  });

  it('a module the role cannot open shows no content', async () => {
    await startSignedInStaff({ ...staff, role: 'operations' }, '/staff/module/promo_codes');
    await waitFor(() => expect(screen).toHavePathname('/staff/module/promo_codes'));
    expect(await screen.findByText(/doesn't have access/)).toBeOnTheScreen();
  });
});
