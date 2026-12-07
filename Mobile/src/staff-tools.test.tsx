import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import MockAdapter from 'axios-mock-adapter';
import { renderRouter } from 'expo-router/testing-library';
import { api, setRequestLogger } from '@/api/client';
import { queryClient } from '@/api/query-client';
import { useSession } from '@/auth/session-store';
import { addDays, todayInCairo } from '@/booking/stay';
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
    const s = { connected: false, active: true, on: () => s, off: () => s, connect: () => s, disconnect: () => s, removeAllListeners: () => s, emit: () => s };
    return s;
  },
}));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn(async () => ({ type: 'opened' })), openAuthSessionAsync: jest.fn() }));

const TODAY = todayInCairo();
const base = { username: 'u', email: 'u@soul.co', is_first_login: 0, page_access: null };
const OPS = { ...base, id: 9, full_name: 'Omar Field', role: 'operations' };
const RESERVATIONS = { ...base, id: 7, full_name: 'Amira Hesham', role: 'reservations' };
const HR = { ...base, id: 20, full_name: 'Hala HR', role: 'hr' };


let http: MockAdapter;
beforeAll(() => setRequestLogger(null));
beforeEach(() => {
  mockStore.clear();
  queryClient.clear();
  http = new MockAdapter(api);
  useSession.setState(useSession.getInitialState());
});
afterEach(() => http.restore());

async function start(user: object, initialUrl: string) {
  mockStore.set('soul.mode', 'staff');
  mockStore.set('soul.staff.token', 'st-1');
  http.onGet('/staff/auth/me').reply(200, { user });
  await renderRouter(APP, { initialUrl });
}
const asked = (method: 'get' | 'post' | 'put', url: string | RegExp) =>
  http.history[method].filter((r) => (typeof url === 'string' ? r.url === url : url.test(String(r.url))));
const body = (method: 'post' | 'put', url: string) => JSON.parse(asked(method, url)[0]!.data);

/** The next month's days, so picked dates are always in the future. */
function nextMonth() {
  const [y, m] = TODAY.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m, 1));
  const month = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  const label = (day: number) => new RegExp(`^${day} ${new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d)}`);
  return { label, iso: (day: number) => `${month}-${String(day).padStart(2, '0')}` };
}

describe('one sign-in for guests and staff (as on the website)', () => {
  it('an email that is not a guest account signs staff in and opens the PMS', async () => {
    http.onPost('/auth/sign-in').reply(401, { error: 'Invalid email or password' });
    http.onPost('/staff/auth/login').reply(200, { token: 'st-9', user: OPS, forcePasswordChange: false });
    http.onGet(/.*/).reply(200, []);
    await renderRouter(APP, { initialUrl: '/sign-in' });
    await fireEvent.changeText(await screen.findByLabelText('Email or Username'), 'omar@soul.co');
    await fireEvent.changeText(screen.getByLabelText('Password'), 'pw');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(asked('post', '/staff/auth/login')).toHaveLength(1));
    expect(body('post', '/staff/auth/login')).toEqual({ identity: 'omar@soul.co', password: 'pw' });
    await waitFor(() => expect(mockStore.get('soul.staff.token')).toBe('st-9'));
  });

  it('a username goes straight to staff, without trying a guest account', async () => {
    http.onPost('/staff/auth/login').reply(200, { token: 'st-9', user: OPS, forcePasswordChange: false });
    http.onGet(/.*/).reply(200, []);
    await renderRouter(APP, { initialUrl: '/sign-in' });
    await fireEvent.changeText(await screen.findByLabelText('Email or Username'), 'omar');
    await fireEvent.changeText(screen.getByLabelText('Password'), 'pw');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(asked('post', '/staff/auth/login')).toHaveLength(1));
    expect(asked('post', '/auth/sign-in')).toHaveLength(0);
  });
});

describe('new reservation (staff)', () => {
  it('checks the form like the website, then sends it to the same endpoint', async () => {
    const d = nextMonth();
    http.onGet('/pms/units').reply(200, [{ id: 'u1', unit_number: 'C2', title: '3BR', project: 'IL Monte Galala', property_type: 'Apartment', price_per_night: 5000 }]);
    http.onGet('/pms/users/sales').reply(200, [{ id: 7, full_name: 'Amira Hesham' }, { id: 3, full_name: 'Other Seller' }]);
    http.onGet('/pms/reservations/blocked-dates').reply(200, []);
    http.onPost('/pms/reservations').reply(201, { id: 900 });
    http.onGet('/pms/reservations/900').reply(200, { id: 900, guest_name: 'Laila', check_in: d.iso(10), check_out: d.iso(13), status: 'confirmed' });
    await start(RESERVATIONS, `/staff/bookings/new?unit=u1&checkin=${d.iso(10)}`);
    expect(await screen.findByText('C2 — IL Monte Galala')).toBeOnTheScreen();
    // Reservations staff only book for themselves (salesUsersForActor), as on the website.
    expect(screen.queryByRole('button', { name: 'Other Seller' })).toBeNull();
    await fireEvent.press(await screen.findByRole('button', { name: d.label(13) }));
    await fireEvent.press(screen.getByRole('button', { name: 'Create reservation' }));
    expect(await screen.findByText('Mobile number is required')).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText('Mobile *'), '+201001112223');
    await fireEvent.press(screen.getByRole('button', { name: 'Create reservation' }));
    expect(await screen.findByText('Enter the utilities per night for this stay (0 if none)')).toBeOnTheScreen();
    expect(asked('post', '/pms/reservations')).toHaveLength(0);
    await fireEvent.changeText(screen.getByLabelText('Utilities per night * (0 if none)'), '0');
    await fireEvent.press(screen.getByRole('button', { name: 'Create reservation' }));
    await waitFor(() => expect(asked('post', '/pms/reservations')).toHaveLength(1));
    expect(body('post', '/pms/reservations')).toMatchObject({
      unit_id: 'u1',
      check_in: d.iso(10),
      check_out: d.iso(13),
      guest_phone: '+201001112223',
      price_per_night: '5000',
      total_amount: '15000',
      sales_person_id: '7',
      housekeeping_fees: 0, // optional: nothing unless staff enter it
      payment_method: 'cash',
      currency: 'EGP',
      utilities_cost_override: '0',
    });
    await waitFor(() => expect(screen).toHavePathname('/staff/bookings/900'));
  });
});

describe('operations ranges', () => {
  it('shows check-ins for this month from the server', async () => {
    http.onGet('/pms/ops/checkins-today').reply(200, { items: [] });
    await start(OPS, '/staff/operations');
    await fireEvent.press(await screen.findByRole('button', { name: 'This month' }));
    await waitFor(() => expect(asked('get', '/pms/ops/checkins-today').some((r) => r.params?.range === 'month')).toBe(true));
  });
});

describe('attendance and requests as schedules', () => {
  it('attendance is a month grid; a day shows its times', async () => {
    http.onGet('/pms/hr/attendance').reply(200, {
      year: Number(TODAY.slice(0, 4)),
      month: Number(TODAY.slice(5, 7)),
      days: [TODAY, addDays(TODAY, 1)],
      staff: [{ id: 3, full_name: 'Mona Sales', role: 'sales' }],
      cells: { [`3|${TODAY}`]: { status: 'late', check_in: '11:20', check_out: null } },
    });
    await start(HR, '/staff/hr/attendance');
    expect(await screen.findByText('Mona Sales')).toBeOnTheScreen();
    await fireEvent.press(screen.getByLabelText(`Mona Sales, ${TODAY}: Late`));
    expect(await screen.findByText('11:20')).toBeOnTheScreen();
  });

  it('my requests switch to a calendar of leave', async () => {
    const leave = { id: 1, staff_user_id: 7, full_name: 'Amira Hesham', status: 'approved', leave_type: 'annual', start_date: TODAY, end_date: TODAY, created_at: TODAY };
    http.onGet('/pms/hr/leave-requests').reply(200, [leave]);
    http.onGet(/\/pms\/hr\/(loans|wfh)/).reply(200, []);
    http.onGet('/pms/hr/my-leave').reply(200, { casual_available: 4, annual_available: 10, paid_excuse_remaining: 2, paid_excuse_max: 2 });
    await start(RESERVATIONS, '/staff/hr/requests');
    await fireEvent.press(await screen.findByRole('tab', { name: 'Calendar' }));
    expect(await screen.findByText('Approved leave')).toBeOnTheScreen();
    expect(screen.getByLabelText(new RegExp(`^Amira Hesham, ${TODAY}: .*Approved`))).toBeOnTheScreen();
  });
});
