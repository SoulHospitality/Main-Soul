import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import MockAdapter from 'axios-mock-adapter';
import { renderRouter } from 'expo-router/testing-library';
import { api, setRequestLogger } from '@/api/client';
import { queryClient } from '@/api/query-client';
import { refreshStaffUser } from '@/auth/session-service';
import { useSession } from '@/auth/session-store';
import { addDays, todayInCairo } from '@/booking/stay';
import { filterReservations } from '@/screens/staff/bookings';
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

const TODAY = todayInCairo();
const base = { username: 'u', email: 'u@soul.co', is_first_login: 0, page_access: null };
const ADMIN = { ...base, id: 1, full_name: 'Nour Admin', role: 'admin' };
const RESERVATIONS = { ...base, id: 7, full_name: 'Amira Hesham', role: 'reservations' };
const OPS = { ...base, id: 9, full_name: 'Omar Field', role: 'operations' };
const MARKETING = { ...base, id: 11, full_name: 'Mona PR', role: 'marketing_pr' };
const WEB_DEV = { ...base, id: 12, full_name: 'Wael Dev', role: 'web_developer' };
/** Same role as OPS, but the CEO narrowed this person to read-only reservations and inbox. */
const OPS_READ_ONLY = { ...OPS, id: 10, full_name: 'Rana Custom', page_access: { reservations: { level: 'read', scope: 'own' }, inbox: { level: 'read' } } };

const reservation = (over: object = {}) => ({
  id: 501,
  guest_name: 'Laila Mostafa',
  guest_phone: '+201001112223',
  guest_email: 'laila@example.test',
  unit_id: 'u-1',
  unit_name: 'C2-CH34',
  unit_title: '3BR Lagoon view',
  project: 'IL Monte Galala',
  check_in: TODAY,
  check_out: addDays(TODAY, 3),
  nights: 3,
  status: 'confirmed',
  payment_status: 'partial',
  total_amount: 30600,
  amount_paid: 10000,
  amount_to_pay: 20600,
  currency: 'EGP',
  booking_source: 'website',
  notes: null,
  sales_person_name: 'Amira Hesham',
  created_by_name: 'Amira Hesham',
  created_at: '2026-11-20T10:00:00Z',
  ...over,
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

async function start(user: object, initialUrl = '/staff') {
  mockStore.set('soul.mode', 'staff');
  mockStore.set('soul.staff.token', 'st-1');
  http.onGet('/staff/auth/me').reply(200, { user });
  await renderRouter(APP, { initialUrl });
}

const asked = (method: 'get' | 'post' | 'patch', url: string | RegExp) =>
  http.history[method].filter((r) => (typeof url === 'string' ? r.url === url : url.test(String(r.url))));

describe('permissions follow the website rules for each person', () => {
  it('a deep link to a page the person cannot open shows No access and never asks the server', async () => {
    await start(WEB_DEV, '/staff/bookings/501');
    expect(await screen.findByText('No access')).toBeOnTheScreen();
    expect(asked('get', /reservations/)).toHaveLength(0);
  });

  it('operations cannot open CRM by URL (no leads page), and More does not list it', async () => {
    await start(OPS, '/staff/crm');
    expect(await screen.findByText('No access')).toBeOnTheScreen();
    expect(asked('get', /leads/)).toHaveLength(0);
  });

  it('a per-user access map replaces the role: inventory closed even though operations normally has units', async () => {
    await start(OPS_READ_ONLY, '/staff/inventory');
    expect(await screen.findByText('No access')).toBeOnTheScreen();
    expect(asked('get', '/pms/units')).toHaveLength(0);
  });

  it('a permission change reaches the app without a new build', async () => {
    await start(RESERVATIONS);
    http.onGet('/pms/reservations').reply(200, []);
    http.onGet('/pms/inbox/badge').reply(200, { badge: 0 });
    expect(await screen.findByRole('tab', { name: 'Bookings' })).toBeOnTheScreen();
    http.onGet('/staff/auth/me').reply(200, { user: { ...RESERVATIONS, page_access: { inbox: { level: 'write' } } } });
    await act(() => refreshStaffUser());
    await waitFor(() => expect(screen.queryByRole('tab', { name: 'Bookings' })).toBeNull());
    expect(screen.getByRole('tab', { name: 'Inbox' })).toBeOnTheScreen();
  });

  it('a 403 from the server shows No access and reloads the profile', async () => {
    http.onGet('/pms/reservations').reply(403, { error: 'You do not have access to this page.' });
    await start(RESERVATIONS, '/staff/bookings');
    expect(await screen.findByText('No access')).toBeOnTheScreen();
    await waitFor(() => expect(asked('get', '/staff/auth/me').length).toBeGreaterThanOrEqual(2));
  });
});

describe('dashboard', () => {
  const stats = (finance: object | null) => ({
    units: { total: 120 },
    reservations: { total: 900 },
    finance,
    kpis: { from: TODAY, to: TODAY, booked_nights: 40, available_nights: 100, occupancy_rate_pct: 40, units_not_ready_today: 1 },
    unitsAtRisk: [{ id: 502, guest_name: 'Karim Adel', unit_name: 'G-12', project: 'Gouna' }],
    calendar: {
      upcomingCheckins: 6,
      checkinsToday: [{ id: 501, guest_name: 'Laila Mostafa', unit_name: 'C2-CH34', project: 'IL Monte Galala' }],
      checkoutsToday: [],
      checkinsCount: 1,
      checkoutsCount: 0,
    },
    projectStats: [],
    recentReservations: [],
  });

  it('the CEO sees the full dashboard, including the money the server sends', async () => {
    http.onGet('/pms/dashboard/stats').reply(200, stats({ monthRevenue: 250000, monthPaid: 200000, pendingPayments: 50000, payoutsDue: 0 }));
    http.onGet('/pms/inbox/badge').reply(200, { badge: 4 });
    await start(ADMIN);
    // The website PMS dashboard: business numbers for the CEO.
    expect(await screen.findByLabelText('Check-ins today: 1')).toBeOnTheScreen();
    expect(screen.getByLabelText('Occupancy (MTD): 40%')).toBeOnTheScreen();
    expect(screen.getByLabelText('Total reservations: 900')).toBeOnTheScreen();
    expect(screen.getByLabelText('Chats waiting: 4')).toBeOnTheScreen();
    expect(screen.getByLabelText('Units not ready: 1')).toBeOnTheScreen();
    expect(screen.getByText('Laila Mostafa')).toBeOnTheScreen();
    expect(asked('get', '/pms/reservations')).toHaveLength(0);
  });

  it('a person given the Dashboard page sees its numbers, never revenue', async () => {
    const custom = { ...OPS, page_access: { dashboard: { level: 'read' } } };
    http.onGet('/pms/dashboard/stats').reply(200, stats(null));
    await start(custom);
    expect(await screen.findByLabelText('Check-ins today: 1')).toBeOnTheScreen();
    expect(screen.queryByText(/Revenue/)).toBeNull();
  });

  it('without the Dashboard page: no dashboard request; today comes from the person’s own reservations', async () => {
    http.onGet('/pms/reservations').reply(200, [reservation(), reservation({ id: 503, check_in: addDays(TODAY, -3), check_out: TODAY, guest_name: 'Sara Nabil' }), reservation({ id: 504, status: 'cancelled' })]);
    http.onGet('/pms/inbox/badge').reply(200, { badge: 0 });
    await start(RESERVATIONS);
    // Reservations staff: their own work numbers, from their own reservations.
    expect(await screen.findByLabelText('Arrivals this week: 1')).toBeOnTheScreen();
    expect(screen.getByLabelText('Chats waiting: 0')).toBeOnTheScreen();
    expect(asked('get', '/pms/dashboard/stats')).toHaveLength(0);
  });

  it('shows an error with retry when stats fail (errors the app does not retry by itself)', async () => {
    http.onGet('/pms/dashboard/stats').replyOnce(404, { error: 'Not found' }).onGet('/pms/dashboard/stats').reply(200, stats(null));
    await start(ADMIN);
    expect(await screen.findByText("Couldn't load the dashboard")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByLabelText('Check-ins today: 1')).toBeOnTheScreen();
  });
});

describe('inbox', () => {
  const conv = { id: 41, status: 'needs_reply', type: 'unknown', priority: 'normal', channel_kind: 'whatsapp', channel_name: 'WA', customer_name: 'Hana Fathy', phone: '+201005556667', last_message_at: Date.now() - 120_000, last_message_preview: 'Is the villa free?', unread_count: 2, sla_due_at: null, assignees: [], stage_key: null };
  const detail = (over: object = {}) => ({
    conversation: { ...conv, email: null, assigned_user_id: null, ...over },
    messages: [
      { id: 1, direction: 'in', sender_type: 'customer', user_id: null, user_name: null, body: 'Hello', attachments: [], delivery_status: null, error: null, created_at: Date.now() - 300_000 },
      { id: 2, direction: 'in', sender_type: 'customer', user_id: null, user_name: null, body: 'Is the villa free?', attachments: [], delivery_status: null, error: null, created_at: Date.now() - 120_000 },
    ],
    notes: [],
    leads: [],
  });
  const counts = { mine: 1, unassigned: 3, open: 9, states: { unread: 2, needs_reply: 4, overdue: 0, snoozed: 1, total: 9 } };
  const inboxMe = { access: true, user: { id: 7, name: 'Amira', role: 'agent' }, permissions: [], stages: [] };

  beforeEach(() => {
    http.onGet('/pms/inbox/me').reply(200, inboxMe);
    http.onGet('/pms/inbox/badge').reply(200, { badge: 1 });
    http.onGet('/pms/inbox/conversations').reply(200, { items: [conv], counts });
    http.onGet('/pms/inbox/conversations/41').reply(200, detail());
    http.onPost('/pms/inbox/conversations/41/read').reply(200, { ok: true });
  });

  it('lists my chats with unread counts, switches queues and searches', async () => {
    await start(RESERVATIONS, '/staff/inbox');
    expect(await screen.findByText('Hana Fathy')).toBeOnTheScreen();
    expect(screen.getByText('2 new')).toBeOnTheScreen();
    expect(screen.getByRole('tab', { name: 'Unassigned, 3' })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('tab', { name: 'Unassigned, 3' }));
    await waitFor(() => expect(asked('get', '/pms/inbox/conversations').some((r) => r.params?.assigned === 'none' && r.params?.view === 'open')).toBe(true));
    await fireEvent.changeText(screen.getByPlaceholderText('Search name or phone'), 'Hana');
    await waitFor(() => expect(asked('get', '/pms/inbox/conversations').some((r) => r.params?.search === 'Hana')).toBe(true), { timeout: 2000 });
  });

  it('opens a chat in order, marks it read, and sends a reply once even on a double tap', async () => {
    let sends = 0;
    http.onPost('/pms/inbox/conversations/41/messages').reply(() => {
      sends += 1;
      return [200, { message: { id: 3, direction: 'out', body: 'Yes it is' } }];
    });
    await start(RESERVATIONS, '/staff/inbox/41');
    expect(await screen.findByText('Hello')).toBeOnTheScreen();
    expect(screen.getByText('Is the villa free?')).toBeOnTheScreen();
    await waitFor(() => expect(asked('post', '/pms/inbox/conversations/41/read')).toHaveLength(1));
    await fireEvent.changeText(screen.getByLabelText('Reply'), 'Yes it is');
    const send = screen.getByRole('button', { name: 'Send' });
    await fireEvent.press(send);
    await fireEvent.press(send);
    await waitFor(() => expect(screen.getByLabelText('Reply').props.value).toBe(''));
    expect(sends).toBe(1);
    expect(JSON.parse(asked('post', '/pms/inbox/conversations/41/messages')[0]!.data)).toEqual({ text: 'Yes it is' });
  });

  it('keeps the draft and shows the server reason when sending fails', async () => {
    http.onPost('/pms/inbox/conversations/41/messages').reply(400, { error: 'The 24-hour WhatsApp window is closed. Send a template.' });
    await start(RESERVATIONS, '/staff/inbox/41');
    await fireEvent.changeText(await screen.findByLabelText('Reply'), 'Hello again');
    await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText(/24-hour WhatsApp window/)).toBeOnTheScreen();
    expect(screen.getByLabelText('Reply').props.value).toBe('Hello again');
  });

  it('takes the chat from the status line, changes its status, and closes it from Chat actions only after choosing a type and confirming', async () => {
    http.onPost('/pms/inbox/conversations/41/assign').reply(200, { assignees: [{ id: 7, name: 'Amira' }] });
    http.onPost('/pms/inbox/conversations/41/status').reply(200, { ok: true });
    http.onPost('/pms/inbox/conversations/41/close').reply(200, { ok: true });
    await start(RESERVATIONS, '/staff/inbox/41');
    expect(await screen.findByText('Unassigned')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Take this chat' }));
    await waitFor(() => expect(asked('post', '/pms/inbox/conversations/41/assign')).toHaveLength(1));
    expect(JSON.parse(asked('post', '/pms/inbox/conversations/41/assign')[0]!.data)).toEqual({ user_id: 7 });

    await fireEvent.press(screen.getByRole('button', { name: 'Chat actions' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Mark as waiting for guest' }));
    await waitFor(() => expect(JSON.parse(asked('post', '/pms/inbox/conversations/41/status')[0]!.data)).toEqual({ status: 'waiting_customer' }));

    expect(screen.queryByRole('button', { name: 'Close chat…' })).toBeNull(); // no close button in the header
    await fireEvent.press(screen.getByRole('button', { name: 'Chat actions' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Close chat…' }));
    expect(screen.getByRole('button', { name: 'Close chat' })).toBeDisabled();
    await fireEvent.press(screen.getByRole('button', { name: 'Existing guest' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Close chat' }));
    expect(asked('post', '/pms/inbox/conversations/41/close')).toHaveLength(0);
    // The confirmation dialog's button (the sheet's own button is still underneath it).
    const confirmClose = await screen.findAllByRole('button', { name: 'Close chat' });
    expect(confirmClose).toHaveLength(2);
    await fireEvent.press(confirmClose[1]!);
    await waitFor(() => expect(asked('post', '/pms/inbox/conversations/41/close')).toHaveLength(1));
    expect(JSON.parse(asked('post', '/pms/inbox/conversations/41/close')[0]!.data)).toEqual({ type: 'existing_guest' });
  });

  it('when on the chat: no Take button, Leave and Snooze sit in the actions sheet', async () => {
    http.onGet('/pms/inbox/conversations/41').reply(200, detail({ assignees: [{ id: 7, name: 'Amira' }] }));
    http.onPost('/pms/inbox/conversations/41/assign').reply(200, { assignees: [] });
    await start(RESERVATIONS, '/staff/inbox/41');
    expect(await screen.findByText('On it: You')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Take this chat' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Chat actions' }));
    expect(screen.getByRole('button', { name: '1 hour' })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Leave this chat' }));
    await waitFor(() => expect(asked('post', '/pms/inbox/conversations/41/assign')).toHaveLength(1));
    expect(JSON.parse(asked('post', '/pms/inbox/conversations/41/assign')[0]!.data)).toEqual({ user_id: 7, remove: true });
  });

  const salesStages = [
    { key: 'interested', name_en: 'Interested', kind: 'open' },
    { key: 'done', name_en: 'Done', kind: 'won' },
    { key: 'low_budget', name_en: 'Low budget', kind: 'lost' },
  ];

  it('shows Unclassified, sets the lead status from the status pill and the classification from Classify', async () => {
    http.onGet('/pms/inbox/me').reply(200, { ...inboxMe, stages: salesStages });
    http.onPost('/pms/inbox/conversations/41/leads').reply(200, { lead: { id: 9, stage_key: 'interested' } });
    http.onPost('/pms/inbox/conversations/41/type').reply(200, { ok: true });
    await start(RESERVATIONS, '/staff/inbox/41');
    await fireEvent.press(await screen.findByRole('button', { name: 'Status: Unclassified' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Interested' }));
    await waitFor(() => expect(asked('post', '/pms/inbox/conversations/41/leads')).toHaveLength(1));
    expect(JSON.parse(asked('post', '/pms/inbox/conversations/41/leads')[0]!.data)).toEqual({ stage_key: 'interested' });
    await waitFor(() => expect(JSON.parse(asked('post', '/pms/inbox/conversations/41/type')[0]!.data)).toEqual({ type: 'sales_lead' }));

    await fireEvent.press(screen.getByRole('button', { name: 'Classify this chat' }));
    expect(screen.queryByRole('button', { name: 'Interested' })).toBeNull(); // Classify lists who they are, not lead statuses
    await fireEvent.press(screen.getByRole('button', { name: 'Complaint' }));
    await waitFor(() => expect(asked('post', '/pms/inbox/conversations/41/type')).toHaveLength(2));
    expect(JSON.parse(asked('post', '/pms/inbox/conversations/41/type')[1]!.data)).toEqual({ type: 'complaint' });
  });

  it('moves an existing lead to a new status', async () => {
    http.onGet('/pms/inbox/me').reply(200, { ...inboxMe, stages: salesStages });
    http.onGet('/pms/inbox/conversations/41').reply(200, { ...detail({ type: 'sales_lead', current_lead_id: 9 }), leads: [{ id: 9, stage_key: 'interested', project: 'Marassi', unit_title: null }] });
    http.onPost('/pms/inbox/leads/9/stage').reply(200, { lead: { id: 9, stage_key: 'low_budget' } });
    await start(RESERVATIONS, '/staff/inbox/41');
    await fireEvent.press(await screen.findByRole('button', { name: 'Status: Interested' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Low budget' }));
    await waitFor(() => expect(asked('post', '/pms/inbox/leads/9/stage')).toHaveLength(1));
    expect(JSON.parse(asked('post', '/pms/inbox/leads/9/stage')[0]!.data)).toEqual({ stage: 'low_budget' });
  });

  it('closing a sales chat with an open lead asks what happened to the lead', async () => {
    http.onGet('/pms/inbox/me').reply(200, { ...inboxMe, stages: salesStages });
    http.onGet('/pms/inbox/conversations/41').reply(200, { ...detail({ type: 'sales_lead', current_lead_id: 9 }), leads: [{ id: 9, stage_key: 'interested', project: null, unit_title: null }] });
    http.onPost('/pms/inbox/conversations/41/close').reply(200, { ok: true });
    await start(RESERVATIONS, '/staff/inbox/41');
    await fireEvent.press(await screen.findByRole('button', { name: 'Chat actions' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Close chat…' }));
    expect(screen.getByText('What happened to this lead?')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Close chat' })).toBeDisabled();
    await fireEvent.press(screen.getByRole('button', { name: 'Still interested: follow up' }));
    expect(screen.getByRole('button', { name: 'Close chat' })).toBeDisabled();
    await fireEvent.press(screen.getByRole('button', { name: 'In 3 days' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Close chat' }));
    const confirmClose = await screen.findAllByRole('button', { name: 'Close chat' });
    await fireEvent.press(confirmClose[1]!);
    await waitFor(() => expect(asked('post', '/pms/inbox/conversations/41/close')).toHaveLength(1));
    const body = JSON.parse(asked('post', '/pms/inbox/conversations/41/close')[0]!.data);
    expect(body.type).toBe('sales_lead');
    expect(body.lead_outcome.stage).toBe('interested');
    expect(body.lead_outcome.follow_up_at).toBeGreaterThan(Date.now() + 2 * 86400_000);
  });

  it('closes a sales chat as lost without a follow-up date', async () => {
    http.onGet('/pms/inbox/me').reply(200, { ...inboxMe, stages: salesStages });
    http.onGet('/pms/inbox/conversations/41').reply(200, detail({ type: 'sales_lead' }));
    http.onPost('/pms/inbox/conversations/41/close').reply(200, { ok: true });
    await start(RESERVATIONS, '/staff/inbox/41');
    await fireEvent.press(await screen.findByRole('button', { name: 'Chat actions' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Close chat…' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Low budget' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Close chat' }));
    const confirmClose = await screen.findAllByRole('button', { name: 'Close chat' });
    await fireEvent.press(confirmClose[1]!);
    await waitFor(() => expect(asked('post', '/pms/inbox/conversations/41/close')).toHaveLength(1));
    expect(JSON.parse(asked('post', '/pms/inbox/conversations/41/close')[0]!.data)).toEqual({ type: 'sales_lead', lead_outcome: { stage: 'low_budget' } });
  });

  it('filters by classification: unclassified, then brokers', async () => {
    await start(RESERVATIONS, '/staff/inbox');
    expect(await screen.findByText('Hana Fathy')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Unclassified' }));
    await waitFor(() => expect(asked('get', '/pms/inbox/conversations').some((r) => r.params?.type === 'unknown')).toBe(true));
    await fireEvent.press(screen.getByRole('button', { name: 'Broker' }));
    await waitFor(() => expect(asked('get', '/pms/inbox/conversations').some((r) => r.params?.type === 'broker')).toBe(true));
  });

  it('read-only inbox access: no composer and no actions', async () => {
    await start(OPS_READ_ONLY, '/staff/inbox/41');
    expect(await screen.findByText('Hello')).toBeOnTheScreen();
    expect(screen.getByText('You have read-only access to the inbox.')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Reply')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Chat actions' })).toBeNull();
  });

  it('a person who is not on the inbox team is told so', async () => {
    http.onGet('/pms/inbox/me').reply(200, { access: false });
    await start(RESERVATIONS, '/staff/inbox');
    expect(await screen.findByText('Inbox not set up for you')).toBeOnTheScreen();
  });
});

describe('CRM', () => {
  const lead = { id: 77, stage_key: 'contacted', stage_name: 'Contacted', stage_kind: 'open', customer_name: 'Youssef Samir', phone: '+201007778889', email: null, owner_name: 'Nour', project: 'Gouna', source: 'whatsapp', check_in: addDays(TODAY, 10), check_out: addDays(TODAY, 14), guests: 4, budget: 40000, temperature: 'hot', conversation_id: 41, channel_kind: 'whatsapp', next_follow_up: null, lost_reason: null, booking_ref: null, reservation_id: null, created_at: Date.now(), updated_at: Date.now() };
  const stages = [
    { key: 'contacted', name_en: 'Contacted', kind: 'open' },
    { key: 'follow_up', name_en: 'Follow up', kind: 'open', requires_follow_up: 1 },
    { key: 'won', name_en: 'Booked', kind: 'won' },
  ];
  beforeEach(() => {
    http.onGet('/pms/inbox/me').reply(200, { access: true, user: { id: 1, name: 'Nour' }, stages });
    http.onGet('/pms/inbox/leads').reply(200, { items: [lead], can_see_all: true });
    http.onGet('/pms/inbox/conversations/41/guest').reply(200, { phone: lead.phone, reservations: [{ id: 501, check_in: TODAY, check_out: addDays(TODAY, 3), status: 'confirmed', unit_number: 'C2-CH34', compound: 'IL Monte Galala' }] });
  });

  it('searches leads, opens one with contact details and stays, and links to the booking', async () => {
    http.onGet('/pms/reservations/501').reply(200, reservation());
    await start(ADMIN, '/staff/crm');
    expect(await screen.findByText('Youssef Samir')).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByPlaceholderText('Search name, phone or booking ref'), 'Yous');
    await waitFor(() => expect(asked('get', '/pms/inbox/leads').some((r) => r.params?.search === 'Yous')).toBe(true), { timeout: 2000 });
    await fireEvent.press(await screen.findByText('Youssef Samir'));
    expect(await screen.findByText('+201007778889')).toBeOnTheScreen();
    await fireEvent.press(await screen.findByText('C2-CH34 · IL Monte Galala'));
    await waitFor(() => expect(screen).toHavePathname('/staff/bookings/501'));
  });

  it('moving to a stage that needs a follow-up asks for the date, then confirms', async () => {
    http.onPost('/pms/inbox/leads/77/stage').reply(200, { lead: { ...lead, stage_key: 'follow_up' } });
    await start(ADMIN, '/staff/crm/77');
    await fireEvent.press(await screen.findByRole('button', { name: 'Follow up' }));
    expect(screen.getByText('This stage needs a follow-up date.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Tomorrow' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Move lead' }));
    await waitFor(() => expect(asked('post', '/pms/inbox/leads/77/stage')).toHaveLength(1));
    const body = JSON.parse(asked('post', '/pms/inbox/leads/77/stage')[0]!.data);
    expect(body.stage).toBe('follow_up');
    expect(body.follow_up_at).toBeGreaterThan(Date.now());
  });
});

describe('inventory', () => {
  const unit = { id: 'u-1', slug: 'c2', title: '3BR Lagoon view', unit_number: 'C2-CH34', status: 'draft', listing_unpublished: true, ops_status: 'available', compound: 'IL Monte Galala', project: 'IL Monte Galala', area: 'Ain Sokhna', beds: 3, baths: 2, guests: 6, size_m2: 140, floor: '2', view: 'Sea', property_type: 'chalet', cover_url: null, photo_urls: [], amenities: ['Pool'], min_nights: 3, listing_type: 'rent', owner_name: 'Mr. Hany' };
  beforeEach(() => {
    http.onGet('/pms/units').reply(200, [unit]);
    http.onGet('/pms/units/status-counts').reply(200, { total: 1, published: 0, unpublished: 1, draft: 0 });
  });

  it('lists units with listing state, filters by status, and publishes after confirming', async () => {
    http.onPatch('/pms/units/u-1/publish').reply(200, { ...unit, status: 'draft', listing_completeness: { complete: false, missing: ['photos'] } });
    await start(ADMIN, '/staff/inventory');
    expect(await screen.findByText('C2-CH34 · 3BR Lagoon view')).toBeOnTheScreen();
    expect(screen.getByText('Unpublished 1')).toBeOnTheScreen();
    await fireEvent.press(screen.getByText('On website 0'));
    await waitFor(() => expect(asked('get', '/pms/units').some((r) => r.params?.status === 'published')).toBe(true));
    await fireEvent.press(screen.getByText('All 1'));
    await fireEvent.press(await screen.findByText('C2-CH34 · 3BR Lagoon view'));
    expect(await screen.findByText('Mr. Hany')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Publish on the website' }));
    expect(asked('patch', /publish/)).toHaveLength(0);
    await fireEvent.press(await screen.findByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(asked('patch', '/pms/units/u-1/publish')).toHaveLength(1));
    expect(await screen.findByText(/The listing still needs: Photos/)).toBeOnTheScreen();
  });

  it('marketing can view units but not publish them (website rule canManageUnits)', async () => {
    await start(MARKETING, '/staff/inventory');
    await fireEvent.press(await screen.findByText('C2-CH34 · 3BR Lagoon view'));
    expect(await screen.findByText('Mr. Hany')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Publish on the website' })).toBeNull();
  });
});

describe('bookings', () => {
  it('filters and searches the person’s list locally', () => {
    const rows = [reservation(), reservation({ id: 600, check_in: addDays(TODAY, 5), check_out: addDays(TODAY, 7), guest_name: 'Adam Fouad' }), reservation({ id: 601, status: 'cancelled', guest_name: 'Old Booking' })] as never[];
    expect(filterReservations(rows, 'upcoming', '', TODAY).map((r: { id: number }) => r.id)).toEqual([501, 600]);
    expect(filterReservations(rows, 'arriving', '', TODAY).map((r: { id: number }) => r.id)).toEqual([501]);
    expect(filterReservations(rows, 'cancelled', '', TODAY).map((r: { id: number }) => r.id)).toEqual([601]);
    expect(filterReservations(rows, 'all', 'adam', TODAY).map((r: { id: number }) => r.id)).toEqual([600]);
    expect(filterReservations(rows, 'all', '1112223', TODAY)).toHaveLength(3);
    const withRef = [reservation({ id: 700, reference: 'SOUL-7F3A91C2' }), reservation({ id: 701 })] as never[];
    expect(filterReservations(withRef, 'all', 'SOUL-7F3A91C2', TODAY).map((r: { id: number }) => r.id)).toEqual([700]);
    expect(filterReservations(withRef, 'all', '7f3a91c2', TODAY).map((r: { id: number }) => r.id)).toEqual([700]);
  });

  it('opens a booking with stay, guest and payment details; reservations staff get no check-in action', async () => {
    http.onGet('/pms/reservations').reply(200, [reservation()]);
    http.onGet('/pms/reservations/501').reply(200, reservation());
    await start(RESERVATIONS, '/staff/bookings');
    await fireEvent.press(await screen.findByText('Laila Mostafa'));
    expect(await screen.findByText('+201001112223')).toBeOnTheScreen();
    expect(screen.getByText('EGP 20,600')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Hand over the unit' })).toBeNull();
  });

  it('operations check-in needs a comment, asks to confirm, sends once, and shows the server reason on refusal', async () => {
    http.onGet('/pms/reservations/501').reply(200, reservation());
    let calls = 0;
    http.onPost('/pms/ops/checkins-today/501/handover').reply(() => {
      calls += 1;
      return [400, { error: 'Collect remaining balance before handover' }];
    });
    await start(OPS, '/staff/bookings/501');
    const handOver = await screen.findByRole('button', { name: 'Hand over the unit' });
    expect(handOver).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText('Handover comment'), 'Keys and 2 access cards given');
    await fireEvent.press(screen.getByRole('button', { name: 'Hand over the unit' }));
    const confirm = await screen.findByRole('button', { name: 'Check in' });
    await fireEvent.press(confirm);
    await fireEvent.press(confirm);
    expect(await screen.findByText('Collect remaining balance before handover')).toBeOnTheScreen();
    expect(calls).toBe(1);
    expect(JSON.parse(asked('post', '/pms/ops/checkins-today/501/handover')[0]!.data)).toEqual({ comment: 'Keys and 2 access cards given' });
  });

  it('check-out is offered on the departure day of a checked-in stay and refreshes the booking', async () => {
    http.onGet('/pms/reservations/501').replyOnce(200, reservation({ status: 'checked_in', check_in: addDays(TODAY, -3), check_out: TODAY })).onGet('/pms/reservations/501').reply(200, reservation({ status: 'checked_out', check_in: addDays(TODAY, -3), check_out: TODAY }));
    http.onPost('/pms/ops/checkouts-today/501/complete').reply(200, {});
    await start(OPS, '/staff/bookings/501');
    await fireEvent.press(await screen.findByRole('button', { name: 'Complete check-out' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Check out' }));
    expect(await screen.findByText('Checked out')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Complete check-out' })).toBeNull();
  });
});
