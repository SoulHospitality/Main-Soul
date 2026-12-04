import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import MockAdapter from 'axios-mock-adapter';
import { renderRouter } from 'expo-router/testing-library';
import { api, setRequestLogger } from '@/api/client';
import { queryClient } from '@/api/query-client';
import { useSession } from '@/auth/session-store';
import { addDays, todayInCairo } from '@/booking/stay';
import { MOBILE_MODULES } from '@/pms/access';
import { RECORD_PAGES, rowsOf } from '@/pms/records';
import { recordFields } from '@/screens/staff/records';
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
const OR = { ...base, id: 5, full_name: 'Owner Relations', role: 'owners_relations' };
const OPS = { ...base, id: 9, full_name: 'Omar Field', role: 'operations' };
const RES = { ...base, id: 7, full_name: 'Amira Hesham', role: 'reservations' };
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
const asked = (m: 'get' | 'post' | 'patch', url: string | RegExp) => http.history[m].filter((r) => (typeof url === 'string' ? r.url === url : url.test(String(r.url))));

describe('every website PMS page in the requested sections has a place in the app', () => {
  const WEBSITE_PAGES: Record<string, string[]> = {
    crm: ['inbox', 'leads', 'inbox_analytics'],
    inventory: ['units', 'projects', 'acquisition', 'owner_statement', 'owner_comments'],
    bookings: ['reservations', 'website_bookings', 'schedule'],
    operations: ['ops_checkins', 'hk_today', 'ops_comments', 'unit_inspections', 'ops_team'],
    hr: ['clock_in', 'users', 'attendance', 'requests', 'holiday_access', 'deductions', 'payroll'],
  };
  const NATIVE_PAGES = ['inbox', 'leads', 'units', 'reservations', 'schedule', 'ops_checkins', 'hk_today', 'ops_comments', 'users', 'attendance', 'requests', 'promo_codes', 'dashboard', 'clock_in', 'owner_statement', 'job_offers'];
  const covered = new Set([...NATIVE_PAGES, ...RECORD_PAGES.map((p) => p.page)])

  it.each(Object.entries(WEBSITE_PAGES))('%s', (_section, pages) => {
    for (const page of pages) expect(covered.has(page) ? page : `missing ${page}`).toBe(page);
  });

  it('the app has exactly the owner\u2019s list of pages, and nothing else', () => {
    const all = ['dashboard', 'kpi', 'audit_log', ...Object.values(WEBSITE_PAGES).flat(), 'promo_codes', 'job_offers'];
    for (const page of all) expect(covered.has(page) ? page : `missing ${page}`).toBe(page);
    const removed = ['website', 'inbox_settings', 'owner_blocks', 'owners', 'damage_reports', 'petty_cash', 'financial_system', 'reports', 'commissions', 'hr_rules', 'payslip'];
    for (const page of removed) expect(covered.has(page) || MOBILE_MODULES.some((m) => m.pages.includes(page)) ? `still has ${page}` : page).toBe(page);
  });
});

describe('record pages', () => {
  it('lists unwrap every response shape', () => {
    expect(rowsOf([{ id: 1 }])).toHaveLength(1);
    expect(rowsOf({ items: [{ id: 1 }, { id: 2 }] })).toHaveLength(2);
    expect(rowsOf({ data: { items: [{ id: 1 }] } })).toHaveLength(1);
    expect(rowsOf({ nothing: true })).toEqual([]);
  });

  it('record details never show secrets or access maps', () => {
    const fields = recordFields({ full_name: 'A', password_hash: 'x', auth_token_version: 3, page_access: { a: 1 }, is_active: true, tags: ['x', 'y'] });
    expect(fields).toEqual([
      ['Full name', 'A'],
      ['Is active', 'Yes'],
      ['Tags', 'x, y'],
    ]);
  });

  it('owner relations: Inventory hub shows their pages; a comment reply is confirmed and sent', async () => {
    http.onGet('/pms/owner-comments').reply(200, { items: [{ id: 31, owner_name: 'Mr. Hany', unit_title: 'C2-CH34', status: 'open', body: 'The AC is noisy' }] });
    http.onPost('/pms/owner-comments/31/reply').reply(200, { ok: true });
    await start(OR, '/staff/section/inventory');
    expect(await screen.findByRole('button', { name: 'Owner comments' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Damage reports' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Owner blocks' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Owner leads' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Owner statement' })).toBeOnTheScreen();
    expect(screen.queryByRole('link')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Owner comments' }));
    await fireEvent.press(await screen.findByText('Mr. Hany'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Reply' }));
    await fireEvent.changeText(screen.getByLabelText('Reply to the owner'), 'A technician comes tomorrow');
    await fireEvent.press(screen.getByRole('button', { name: 'Reply' }));
    await fireEvent.press((await screen.findAllByRole('button', { name: 'Reply' })).at(-1)!);
    await waitFor(() => expect(asked('post', '/pms/owner-comments/31/reply')).toHaveLength(1));
    expect(JSON.parse(asked('post', '/pms/owner-comments/31/reply')[0]!.data)).toEqual({ body: 'A technician comes tomorrow' });
  });

  it('online requests: rejecting needs a reason; the server’s refusal is shown', async () => {
    http.onGet('/pms/website-bookings').reply(200, [{ id: 88, guest_name: 'Tarek', status: 'pending', checkin: addDays(TODAY, 4), checkout: addDays(TODAY, 6) }]);
    http.onPost('/pms/website-bookings/88/reject').reply(409, { error: 'This request was already handled' });
    await start(RES, '/staff/records/website-requests/88');
    await fireEvent.press(await screen.findByRole('button', { name: 'Reject request' }));
    expect(screen.getByRole('button', { name: 'Reject request' })).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText('Reason (sent to the team)'), 'Unit under maintenance');
    await fireEvent.press(screen.getByRole('button', { name: 'Reject request' }));
    await fireEvent.press((await screen.findAllByRole('button', { name: 'Reject request' })).at(-1)!);
    expect(await screen.findByText('This request was already handled')).toBeOnTheScreen();
  });

  it('online requests: deleting needs an explanation of at least 10 characters and sends it', async () => {
    http.onGet('/pms/website-bookings').reply(200, [{ id: 88, guest_name: 'Tarek', status: 'pending', checkin: addDays(TODAY, 4), checkout: addDays(TODAY, 6) }]);
    http.onPost('/pms/website-bookings/88/delete').reply(200, { ok: true, id: 88 });
    await start(RES, '/staff/records/website-requests/88');
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete request' }));
    await fireEvent.changeText(screen.getByLabelText('Why is it being deleted?'), 'spam');
    expect(screen.getByRole('button', { name: 'Delete request' })).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText('Why is it being deleted?'), 'Duplicate of request 87');
    await fireEvent.press(screen.getByRole('button', { name: 'Delete request' }));
    await fireEvent.press((await screen.findAllByRole('button', { name: 'Delete request' })).at(-1)!);
    await waitFor(() => expect(asked('post', '/pms/website-bookings/88/delete')).toHaveLength(1));
    expect(JSON.parse(asked('post', '/pms/website-bookings/88/delete')[0]!.data)).toEqual({ reason: 'Duplicate of request 87' });
  });

  it('a page outside the person’s access is closed by URL and never requested', async () => {
    await start(OPS, '/staff/records/payroll');
    expect(await screen.findByText('No access')).toBeOnTheScreen();
    expect(asked('get', '/pms/hr/payroll')).toHaveLength(0);
  });

  it('HR: holiday access change is offered to HR and confirmed', async () => {
    http.onGet('/pms/hr/holiday-access').reply(200, [{ id: 9, full_name: 'Omar Field', role: 'operations', holiday_access: 'auto' }]);
    http.onPatch('/pms/hr/holiday-access/9').reply(200, { id: 9, holiday_access: 'granted' });
    await start(HR, '/staff/records/holiday-access/9');
    await fireEvent.press(await screen.findByRole('button', { name: 'Grant holidays' }));
    await fireEvent.press((await screen.findAllByRole('button', { name: 'Grant holidays' })).at(-1)!);
    await waitFor(() => expect(asked('patch', '/pms/hr/holiday-access/9')).toHaveLength(1));
    expect(JSON.parse(asked('patch', '/pms/hr/holiday-access/9')[0]!.data)).toEqual({ holiday_access: 'granted' });
  });

  it('object pages (inbox analytics) show their figures, with no website link', async () => {
    http.onGet('/pms/inbox/analytics').reply(200, { total_conversations: 120, avg_first_response_seconds: 95, by_channel: { whatsapp: 80, instagram: 40 } });
    await start(ADMIN, '/staff/records/inbox-analytics');
    expect(await screen.findByText('120')).toBeOnTheScreen();
    expect(screen.getByText('By channel')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Open on the website' })).toBeNull();
  });

  it('KPI & Audit: admin reads the audit log and KPI in the app; commissions are gone', async () => {
    http.onGet('/pms/audit-log').reply(200, { events: [{ id: 'a1', action: 'DELETE_WEBSITE_BOOKING', actor_name: 'Nour Admin', category: 'bookings', created_at: '2026-12-01T10:00:00Z', unit_code: 'G-12' }], next_cursor: null });
    http.onGet('/pms/kpi').reply(200, { today: TODAY, staff: [{ id: 7, full_name: 'Amira Hesham', role: 'reservations', score: 92, kpis: [{}, {}] }] });
    await start(ADMIN, '/staff/section/management');
    await fireEvent.press(await screen.findByText('Audit Log'));
    expect(await screen.findByText('Delete website booking')).toBeOnTheScreen();
    expect(screen.getByText(/Nour Admin · G-12/)).toBeOnTheScreen();
    await start(ADMIN, '/staff/records/kpi');
    expect(await screen.findByText(/Score 92% · 2 KPIs/)).toBeOnTheScreen();
    await start(ADMIN, '/staff/records/commissions');
    expect(await screen.findByText('No access')).toBeOnTheScreen();
    expect(asked('get', '/pms/commissions')).toHaveLength(0);
  });

  it('online requests load only the two open lists (assigned pending + unassigned), merged', async () => {
    http.onGet('/pms/website-bookings', { params: { status: 'pending' } }).reply(200, [{ id: 1, guest_name: 'Laila', status: 'pending', checkin: '2026-12-20', checkout: '2026-12-22' }]);
    http.onGet('/pms/website-bookings', { params: { status: 'unassigned' } }).reply(200, [{ id: 2, guest_name: 'Karim', status: 'held', checkin: '2026-12-24', checkout: '2026-12-26' }, { id: 1, guest_name: 'Laila', status: 'pending', checkin: '2026-12-20', checkout: '2026-12-22' }]);
    await start(RES, '/staff/records/website-requests');
    expect(await screen.findByText('Laila')).toBeOnTheScreen();
    expect(screen.getByText('Karim')).toBeOnTheScreen();
    expect(screen.getAllByText('Laila')).toHaveLength(1);
    const calls = asked('get', '/pms/website-bookings');
    expect(calls.map((c) => c.params?.status).sort()).toEqual(['pending', 'unassigned']);
  });
});

describe('schedule', () => {
  it('shows who is in each unit that night; out-of-scope stays don’t open', async () => {
    http.onGet('/pms/reservations/schedule').reply(200, {
      units: [{ id: 'u1', title: 'Lagoon 3BR', unit_number: 'C2' }, { id: 'u2', title: 'Sea 2BR', unit_number: 'G1' }],
      reservations: [{ id: 501, unit_id: 'u1', guest_name: 'Laila', check_in: addDays(TODAY, -1), check_out: addDays(TODAY, 2), status: 'confirmed', source: 'pms', in_scope: true }],
    });
    http.onGet('/pms/reservations/501').reply(200, { id: 501, guest_name: 'Laila', check_in: TODAY, check_out: TODAY, status: 'confirmed' });
    await start(RES, '/staff/schedule');
    // Multi-calendar: units down the side, a bar per stay across its nights.
    expect(await screen.findByText('Laila · 3n')).toBeOnTheScreen();
    expect(screen.getByText('C2')).toBeOnTheScreen();
    expect(screen.getByText('G1')).toBeOnTheScreen();
    expect(asked('get', '/pms/reservations/schedule')[0]!.params).toEqual({ from: addDays(TODAY, -3), to: addDays(TODAY, 39) });
    await fireEvent.press(screen.getByRole('button', { name: `Laila, ${addDays(TODAY, -1)} to ${addDays(TODAY, 2)}` }));
    await waitFor(() => expect(screen).toHavePathname('/staff/bookings/501'));
  });

  it('free nights show their nightly price; booked nights don’t', async () => {
    http.onGet('/pms/reservations/schedule').reply(200, {
      units: [{ id: 'u1', title: 'Lagoon 3BR', unit_number: 'C2' }],
      reservations: [{ id: 502, unit_id: 'u1', guest_name: 'Laila', check_in: TODAY, check_out: addDays(TODAY, 2), status: 'confirmed', source: 'pms', in_scope: true }],
    });
    http.onGet('/pms/daily-prices').reply(200, [
      { unit_id: 'u1', date: TODAY, price: 4800 },
      { unit_id: 'u1', date: addDays(TODAY, 2), price: 5200 },
      { unit_id: 'u1', date: addDays(TODAY, 3), price: 12500 },
    ]);
    await start(RES, '/staff/schedule');
    expect(await screen.findByText('5,200')).toBeOnTheScreen();
    expect(screen.getByText('12.5k')).toBeOnTheScreen();
    expect(screen.queryByText('4,800')).toBeNull();
    expect(asked('get', '/pms/daily-prices')[0]!.params).toEqual({ from_date: addDays(TODAY, -3), to_date: addDays(TODAY, 39) });
  });

  it('the Bookings tab links to Schedule and Online requests for reservations staff', async () => {
    http.onGet('/pms/reservations').reply(200, []);
    await start(RES, '/staff/bookings');
    expect(await screen.findByRole('button', { name: 'Schedule' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Online requests' })).toBeOnTheScreen();
  });
});
