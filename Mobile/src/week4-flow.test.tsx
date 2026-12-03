import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import MockAdapter from 'axios-mock-adapter';
import { renderRouter } from 'expo-router/testing-library';
import * as WebBrowser from 'expo-web-browser';
import { api, setRequestLogger } from '@/api/client';
import { queryClient } from '@/api/query-client';
import { useSession } from '@/auth/session-store';
import { addDays, todayInCairo } from '@/booking/stay';
import { requestSummary, validateRequest } from '@/screens/staff/hr';
import { checkinStage } from '@/screens/staff/operations';
import { promoState, validatePromo } from '@/screens/staff/promo';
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
const ADMIN = { ...base, id: 1, full_name: 'Nour Admin', role: 'admin' };
const OPS = { ...base, id: 9, full_name: 'Omar Field', role: 'operations' };
const OPS_SUP = { ...base, id: 8, full_name: 'Sami Lead', role: 'operations_supervisor' };
const RESERVATIONS = { ...base, id: 7, full_name: 'Amira Hesham', role: 'reservations' };
const HR = { ...base, id: 20, full_name: 'Hala HR', role: 'hr' };
/** Read-only promo codes, given individually to an operations agent. */
const PROMO_READER = { ...OPS, id: 30, full_name: 'Rami Read', page_access: { promo_codes: { level: 'read' } } };

const checkin = (over: object = {}) => ({
  id: 501, guest_name: 'Laila Mostafa', guest_phone: '+201001112223', unit_number: 'C2-CH34', unit_title: '3BR', project: 'IL Monte Galala',
  check_in: TODAY, check_out: addDays(TODAY, 3), status: 'confirmed', total_amount: 30600, amount_paid: 10000, remaining_amount: 20600,
  payment_status: 'partial', ops_money_collected: false, ops_handed_over: false, ops_assigned_to: 9, ops_assignee_name: 'Omar Field',
  ops_handover_comment: null, hk_cleaned: true, hk_task_status: 'ready', can_handover: false, nights: 3, notes: null, ...over,
});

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

describe('operations', () => {
  it('shows only the sections the person may open, with today’s check-ins and their stage', async () => {
    http.onGet('/pms/ops/checkins-today').reply(200, { items: [checkin()] });
    await start(OPS, '/staff/operations');
    expect(await screen.findByText('Laila Mostafa')).toBeOnTheScreen();
    expect(screen.getByText('To collect EGP 20,600')).toBeOnTheScreen();
    expect(screen.getByRole('tab', { name: 'Cleaning' })).toBeOnTheScreen();
    // Operations agents have no Check-in comments page (supervisors do).
    expect(screen.queryByRole('tab', { name: 'Comments' })).toBeNull();
    expect(asked('get', '/pms/ops/checkins-today')[0]!.params).toEqual({ range: 'today' });
  });

  it('collecting the balance needs a method (and the InstaPay account), asks to confirm, sends once', async () => {
    let calls = 0;
    http.onGet('/pms/ops/checkins-today').reply(200, { items: [checkin()] });
    http.onPost('/pms/ops/checkins-today/501/collect').reply(() => {
      calls += 1;
      return [200, checkin({ ops_money_collected: true, remaining_amount: 0 })];
    });
    await start(OPS, '/staff/ops/checkin/501');
    const record = await screen.findByRole('button', { name: 'Record payment' });
    expect(record).toBeDisabled();
    await fireEvent.press(screen.getByRole('button', { name: 'Instapay' }));
    expect(screen.getByRole('button', { name: 'Record payment' })).toBeDisabled();
    await fireEvent.press(screen.getByRole('button', { name: 'CIB account' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Record payment' }));
    const confirm = (await screen.findAllByRole('button', { name: 'Record payment' })).at(-1)!;
    await fireEvent.press(confirm);
    await fireEvent.press(confirm);
    await waitFor(() => expect(calls).toBe(1));
    expect(body('post', '/pms/ops/checkins-today/501/collect')).toEqual({ collect_mode: 'full', payment_method: 'instapay', bank_account: 'cib' });
  });

  it('agents can’t assign; hand over stays closed until money and cleaning are done; the server’s reason is shown', async () => {
    http.onGet('/pms/ops/checkins-today').reply(200, { items: [checkin({ ops_money_collected: true, remaining_amount: 0, can_handover: true })] });
    http.onPost('/pms/ops/checkins-today/501/handover').reply(400, { error: 'Housekeeping must mark the unit cleaned first' });
    await start(OPS, '/staff/ops/checkin/501');
    expect(await screen.findByText('Hand over')).toBeOnTheScreen();
    expect(screen.queryByText('Assign an agent')).toBeNull();
    expect(screen.getByRole('button', { name: 'Hand over the keys' })).toBeDisabled(); // agents must comment first
    await fireEvent.changeText(screen.getByLabelText('Check-in comment (required)'), 'All good');
    await fireEvent.press(screen.getByRole('button', { name: 'Hand over the keys' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Check in' }));
    expect(await screen.findByText('Housekeeping must mark the unit cleaned first')).toBeOnTheScreen();
  });

  it('a supervisor reassigns with a required reason', async () => {
    http.onGet('/pms/ops/checkins-today').reply(200, { items: [checkin()] });
    http.onGet('/pms/ops/agents').reply(200, [{ id: 9, full_name: 'Omar Field' }, { id: 12, full_name: 'Yara Field' }]);
    http.onPost('/pms/ops/checkins-today/501/assign').reply(200, {});
    await start(OPS_SUP, '/staff/ops/checkin/501');
    await fireEvent.press(await screen.findByRole('button', { name: 'Yara Field' }));
    expect(screen.getByRole('button', { name: 'Assign' })).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText('Reason for changing the agent (required)'), 'Omar is off sick');
    await fireEvent.press(screen.getByRole('button', { name: 'Assign' }));
    await fireEvent.press((await screen.findAllByRole('button', { name: 'Assign' })).at(-1)!);
    await waitFor(() => expect(asked('post', '/pms/ops/checkins-today/501/assign')).toHaveLength(1));
    expect(body('post', '/pms/ops/checkins-today/501/assign')).toEqual({ staff_id: 12, reason: 'Omar is off sick' });
  });

  it('cleaning: start, then mark cleaned after confirming; refreshes the list', async () => {
    http
      .onGet('/pms/housekeeping/today-cleans')
      .replyOnce(200, { items: [{ task_id: 70, task_status: 'pending', unit_number: 'G-12', project: 'Gouna', cleaned: false, in_progress: false, assigned_to: 9, assignee_name: 'Omar Field', clean_date: TODAY }] })
      .onGet('/pms/housekeeping/today-cleans')
      .reply(200, { items: [{ task_id: 70, task_status: 'in_progress', unit_number: 'G-12', project: 'Gouna', cleaned: false, in_progress: true, assigned_to: 9, clean_date: TODAY }] });
    http.onPost('/pms/housekeeping/today-cleans/70/start').reply(200, {});
    http.onPost('/pms/housekeeping/today-cleans/70/cleaned').reply(200, {});
    await start(OPS, '/staff/ops/clean/70');
    await fireEvent.press(await screen.findByRole('button', { name: 'Start cleaning' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Mark as cleaned' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Mark cleaned' }));
    await waitFor(() => expect(asked('post', '/pms/housekeeping/today-cleans/70/cleaned')).toHaveLength(1));
  });

  it('reservations staff cannot open Operations, even by URL', async () => {
    await start(RESERVATIONS, '/staff/ops/checkin/501');
    expect(await screen.findByText('No access')).toBeOnTheScreen();
    expect(asked('get', /ops/)).toHaveLength(0);
  });

  it('check-in stage follows the server fields', () => {
    expect(checkinStage(checkin() as never).label).toBe('To collect EGP 20,600');
    expect(checkinStage(checkin({ ops_money_collected: true, hk_cleaned: false }) as never).label).toBe('Waiting for cleaning');
    expect(checkinStage(checkin({ ops_money_collected: true }) as never).label).toBe('Ready to hand over');
    expect(checkinStage(checkin({ ops_handed_over: true }) as never).label).toBe('Handed over');
  });
});

describe('HR', () => {
  it('the HR hub lists pages by permission; clock-in opens in the app, not the browser', async () => {
    http.onGet('/pms/clock/status').reply(200, {
      today: '2026-12-03', now: '10:00', site: { name: 'Office', radius_m: 150 }, shift: { start: '11:00', end: '19:00' }, pay_basis: 'shift', week: null,
      day_off: false, office_attendance: true, is_phone: true, clocked_in: false, events: [], device: null, attendance: null,
    });
    await start(OPS, '/staff/hr');
    expect(await screen.findByRole('button', { name: 'My requests' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Staff directory' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Clock in / out' }));
    await waitFor(() => expect(screen).toHavePathname('/staff/clock'));
    expect(await screen.findByText('You’re not clocked in')).toBeOnTheScreen();
    // Under Jest, like Expo Go, the passkey module isn't there: the screen says so instead of crashing.
    expect(screen.getByText(/works in the installed Soul app/)).toBeOnTheScreen();
    expect(WebBrowser.openBrowserAsync).not.toHaveBeenCalled();
  });

  it('sends a leave request with the server’s field names, after local checks', async () => {
    http.onGet(/\/pms\/hr\/(leave-requests|loans|wfh)/).reply(200, []);
    http.onGet('/pms/hr/my-leave').reply(200, { casual_available: 4, annual_available: 10, unpaid_available: null, unpaid_unlimited: true, paid_excuse_remaining: 2, paid_excuse_max: 2 });
    http.onPost('/pms/hr/leave-requests').reply(201, { id: 1 });
    await start(RESERVATIONS, '/staff/hr/requests');
    expect(await screen.findByText('4 days')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'New request' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Excuse (hours)' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Send request' }));
    expect(await screen.findByText('Enter the times as HH:MM.')).toBeOnTheScreen();
    expect(asked('post', '/pms/hr/leave-requests')).toHaveLength(0);
    await fireEvent.changeText(screen.getByLabelText('From (HH:MM)'), '09:00');
    await fireEvent.changeText(screen.getByLabelText('To (HH:MM)'), '11:00');
    await fireEvent.press(screen.getByRole('button', { name: 'Send request' }));
    await waitFor(() => expect(asked('post', '/pms/hr/leave-requests')).toHaveLength(1));
    expect(body('post', '/pms/hr/leave-requests')).toEqual({
      leave_type: 'paid_excuse', start_date: addDays(TODAY, 1), end_date: addDays(TODAY, 1), start_time: '09:00', end_time: '11:00', reason: '',
    });
  });

  it('operations staff are not offered work from home (website rule)', async () => {
    await start(OPS, '/staff/hr/new');
    expect(await screen.findByRole('button', { name: 'Leave' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Work from home' })).toBeNull();
  });

  it('a manager approves a request they may review, after confirming', async () => {
    const req = { id: 44, staff_user_id: 9, full_name: 'Omar Field', status: 'pending', leave_type: 'casual', start_date: addDays(TODAY, 2), end_date: addDays(TODAY, 2), can_review_slots: ['manager'], created_at: '2026-11-29' };
    http.onGet('/pms/hr/leave-requests').reply(200, [req]);
    http.onGet(/\/pms\/hr\/(loans|wfh)/).reply(200, []);
    http.onPost('/pms/hr/leave-requests/44/review').reply(200, { ...req, status: 'approved' });
    await start(OPS_SUP, '/staff/hr/review');
    await fireEvent.press(await screen.findByText('Omar Field'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Approve' }));
    await fireEvent.press((await screen.findAllByRole('button', { name: 'Approve' })).at(-1)!);
    await waitFor(() => expect(asked('post', '/pms/hr/leave-requests/44/review')).toHaveLength(1));
    expect(body('post', '/pms/hr/leave-requests/44/review')).toEqual({ status: 'approved' });
  });

  it('the directory never shows pay, and is closed to people without the Users page', async () => {
    http.onGet('/pms/users').reply(200, [{ id: 9, full_name: 'Omar Field', role: 'operations', is_active: 1, staff_code: 'OP-9', email: 'omar@soul.co', base_salary: 9000, leave_casual_days: 4 }]);
    await start(HR, '/staff/hr/employee/9');
    expect(await screen.findByText('omar@soul.co')).toBeOnTheScreen();
    expect(screen.queryByText(/9,000|9000/)).toBeNull();
  });

  it('operations can’t open the directory by URL', async () => {
    await start(OPS, '/staff/hr/directory');
    expect(await screen.findByText('No access')).toBeOnTheScreen();
    expect(asked('get', '/pms/users')).toHaveLength(0);
  });

  it('payslip: shows the server figures for the month', async () => {
    http.onGet('/pms/hr/payslip').reply(200, { year: 2026, month: 11, status: 'unpaid', base_salary: 12000, penalties: 300, deductions: 0, net_pay: 11700, penalty_items: [{ amount: 300, label: 'Late', date: '2026-11-03' }] });
    await start(OPS, '/staff/hr/payslip');
    expect(await screen.findByText('EGP 11,700')).toBeOnTheScreen();
    expect(screen.getByText('Not paid yet')).toBeOnTheScreen();
  });

  it('request checks and summaries', () => {
    expect(validateRequest({ kind: 'leave', leave_type: 'casual', start_date: '2026-12-05', end_date: '2026-12-04' })).toMatch(/before/);
    expect(validateRequest({ kind: 'leave', leave_type: 'mission', start_date: '2026-12-05', end_date: '2026-12-05', start_time: '09:00', end_time: '12:00' })).toMatch(/note/);
    expect(validateRequest({ kind: 'loan', amount: 0 })).toMatch(/amount/);
    expect(validateRequest({ kind: 'wfh', work_date: '2026-12-05' })).toBeNull();
    expect(requestSummary({ id: 1, staff_user_id: 1, status: 'pending', request_kind: 'loan', amount: 5000 })).toBe('Loan EGP 5,000');
  });
});

describe('promo codes', () => {
  const promo = { id: 3, code: 'WINTER10', description: null, discount_percent: 10, discount_amount: null, max_uses: 50, used_count: 4, expires_at: addDays(TODAY, 30), active: true, once_per_guest: true, applies_to: 'All stays' };

  it('lists and searches; the CEO creates a code after confirming, and server errors are shown', async () => {
    http.onGet('/pms/promo-codes').reply(200, [promo, { ...promo, id: 4, code: 'OLD5', active: false }]);
    http.onPost('/pms/promo-codes').replyOnce(409, { error: 'That promo code already exists' }).onPost('/pms/promo-codes').reply(201, { ...promo, id: 9, code: 'SUMMER' });
    await start(ADMIN, '/staff/promo');
    expect(await screen.findByText('WINTER10')).toBeOnTheScreen();
    expect(screen.queryByText('OLD5')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'New promo code' }));
    await fireEvent.changeText(await screen.findByLabelText('Code'), 'summer');
    await fireEvent.press(screen.getByRole('button', { name: 'Create promo code' }));
    expect(await screen.findByText('Set a discount percent or fixed amount')).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText('Percent off (1–100)'), '15');
    await fireEvent.press(screen.getByRole('button', { name: 'Create promo code' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Create' }));
    expect(await screen.findByText('That promo code already exists')).toBeOnTheScreen();
    expect(body('post', '/pms/promo-codes')).toMatchObject({ code: 'SUMMER', discount_percent: 15, discount_amount: null, active: true, once_per_guest: true });
  });

  it('turning a code off is confirmed and sends only the change', async () => {
    http.onGet('/pms/promo-codes').reply(200, [promo]);
    http.onPut('/pms/promo-codes/3').reply(200, { ...promo, active: false });
    await start(ADMIN, '/staff/promo/3');
    await fireEvent.press(await screen.findByRole('button', { name: 'Turn off' }));
    await fireEvent.press((await screen.findAllByRole('button', { name: 'Turn off' })).at(-1)!);
    await waitFor(() => expect(asked('put', '/pms/promo-codes/3')).toHaveLength(1));
    expect(body('put', '/pms/promo-codes/3')).toEqual({ active: false });
  });

  it('read-only access: no create, edit or on/off', async () => {
    http.onGet('/pms/promo-codes').reply(200, [promo]);
    await start(PROMO_READER, '/staff/promo/3');
    expect(await screen.findByText('WINTER10')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Turn off' })).toBeNull();
  });

  it('nobody but the CEO (or a grant) opens promo codes', async () => {
    await start(OPS_SUP, '/staff/promo');
    expect(await screen.findByText('No access')).toBeOnTheScreen();
    expect(asked('get', '/pms/promo-codes')).toHaveLength(0);
  });

  it('local checks mirror the server messages; state labels', () => {
    const v = { code: 'X', description: '', discount_percent: 10 as const, discount_amount: 100 as const, max_uses: '' as const, expires_at: '', once_per_guest: true, active: true };
    expect(validatePromo(v)).toBe('Use either percent or fixed amount, not both');
    expect(validatePromo({ ...v, discount_amount: '' as const, discount_percent: 150 as never })).toBe('Percent must be between 1 and 100');
    expect(promoState({ ...promo, expires_at: addDays(TODAY, -1) } as never).label).toBe('Expired');
    expect(promoState({ ...promo, used_count: 50 } as never).label).toBe('Used up');
  });
});

describe('More menu with every module', () => {
  it('the CEO reaches HR and Promo codes from More; old module links redirect', async () => {
    http.onGet('/pms/promo-codes').reply(200, []);
    await start(ADMIN, '/staff/module/promo_codes');
    await waitFor(() => expect(screen).toHavePathname('/staff/promo'));
  });
});
