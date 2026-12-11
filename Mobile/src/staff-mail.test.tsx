import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import MockAdapter from 'axios-mock-adapter';
import { renderRouter } from 'expo-router/testing-library';
import { Linking } from 'react-native';
import { api, setRequestLogger } from '@/api/client';
import { queryClient } from '@/api/query-client';
import { useSession } from '@/auth/session-store';
import { hrefFrom } from '@/notifications/push';
import { canOpenPage } from '@/pms/access';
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
jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: 'file:///cache/receipt.pdf', name: 'receipt.pdf', mimeType: 'application/pdf', size: 2048 }] })),
}));

const base = { username: 'u', email: 'u@soul.co', is_first_login: 0, page_access: null };
const OPS = { ...base, id: 9, full_name: 'Omar Field', role: 'operations' };
const OWNER = { ...base, id: 30, full_name: 'Olfat Owner', role: 'owner' };

const ACCOUNT = {
  email: 'omar@soulhospitality.com', display_name: 'Omar', username: 'omar@soulhospitality.com',
  imap_host: 'mail.soulhospitality.com', imap_port: 993, smtp_host: 'mail.soulhospitality.com', smtp_port: 465,
  notify: true, unread_count: 1, last_error: null,
};
const PAGE = {
  items: [
    { uid: 12, from: { name: 'Sara Ali', address: 'sara@guest.com' }, subject: 'Booking documents', date: '2026-12-10T08:00:00Z', seen: false, has_attachments: true },
    { uid: 11, from: { name: '', address: 'ops@vendor.com' }, subject: 'Invoice', date: '2026-12-09T08:00:00Z', seen: true, has_attachments: false },
  ],
  total: 2, page: 0, has_more: false,
};
const MESSAGE = {
  uid: 12, subject: 'Booking documents', from: { name: 'Sara Ali', address: 'sara@guest.com' },
  to: [{ name: '', address: 'omar@soulhospitality.com' }], cc: [], reply_to: [], date: '2026-12-10T08:00:00Z',
  message_id: '<first@guest.com>', references: '<first@guest.com>', text: 'Hello team, my passport is attached.',
  attachments: [{ index: 0, filename: 'passport.pdf', content_type: 'application/pdf', size: 13 }],
};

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

describe('Mail access', () => {
  it('every staff member may open Mail, property owners may not', () => {
    expect(canOpenPage(OPS as never, 'mail')).toBe(true);
    expect(canOpenPage({ ...base, id: 1, full_name: 'Hala', role: 'hr' } as never, 'mail')).toBe(true);
    expect(canOpenPage(OWNER as never, 'mail')).toBe(false);
  });

  it('a new-email notification opens Mail', () => {
    expect(hrefFrom({ type: 'mail', url: '/staff/mail', uid: 12 })).toBe('/staff/mail');
  });
});

describe('Mail screens', () => {
  it('connect: servers are filled from the address, the server error is shown, then the inbox opens', async () => {
    http.onGet('/pms/mail/account').replyOnce(200, { account: null });
    http.onPut('/pms/mail/account').replyOnce(400, { error: 'Sign-in to the incoming (IMAP) server failed. Check the username and password.' });
    await start(OPS, '/staff/mail');
    await screen.findByText(/Your password is stored encrypted/);
    await fireEvent.changeText(screen.getByLabelText('Email address'), 'omar@soulhospitality.com');
    expect(screen.getAllByLabelText('Server')[0]!.props.value).toBe('mail.soulhospitality.com');
    await fireEvent.changeText(screen.getByLabelText('Password'), 'wrong');
    await fireEvent.press(screen.getByRole('button', { name: 'Connect' }));
    await screen.findByText(/Sign-in to the incoming \(IMAP\) server failed/);

    http.onPut('/pms/mail/account').replyOnce(200, { account: ACCOUNT });
    http.onGet('/pms/mail/messages').reply(200, PAGE);
    await fireEvent.changeText(screen.getByLabelText('Password'), 'right');
    await fireEvent.press(screen.getByLabelText('Connect'));
    await screen.findByText('Booking documents');
    const sent = JSON.parse(http.history.put.at(-1)!.data);
    expect(sent).toMatchObject({ email: 'omar@soulhospitality.com', password: 'right', imap_port: 993, smtp_port: 465, notify: true });
  });

  it('inbox -> open email -> attachment link -> reply with a file', async () => {
    http.onGet('/pms/mail/account').reply(200, { account: ACCOUNT });
    http.onGet('/pms/mail/messages').reply(200, PAGE);
    http.onGet('/pms/mail/messages/12').reply(200, { message: MESSAGE });
    http.onPost('/pms/mail/messages/12/attachments/0/link').reply(200, { url: '/api/mail-files/tok' });
    http.onPost('/pms/mail/send').reply(200, { sent: true, saved_to_sent: true });
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);

    await start(OPS, '/staff/mail');
    const row = await screen.findByLabelText('Unread: Sara Ali. Booking documents');
    await fireEvent.press(row);
    await screen.findByText('Hello team, my passport is attached.');

    await fireEvent.press(screen.getByLabelText('Open attachment passport.pdf'));
    await waitFor(() => expect(open).toHaveBeenCalledWith(expect.stringMatching(/\/api\/mail-files\/tok$/)));

    await fireEvent.press(screen.getByLabelText('Reply'));
    await screen.findByText(/^From: Omar <omar@soulhospitality\.com>/);
    expect(screen.getByLabelText('To').props.value).toBe('sara@guest.com');
    expect(screen.getByLabelText('Subject').props.value).toBe('Re: Booking documents');
    await fireEvent.press(screen.getByLabelText('Attach files'));
    await screen.findByText('receipt.pdf');
    await fireEvent.press(screen.getByLabelText('Send'));
    await waitFor(() => expect(http.history.post.some((r) => r.url === '/pms/mail/send')).toBe(true));
    const form = http.history.post.find((r) => r.url === '/pms/mail/send')!.data as FormData;
    expect(form.get('to')).toBe('sara@guest.com');
    expect(form.get('subject')).toBe('Re: Booking documents');
    expect(form.get('in_reply_to')).toBe('<first@guest.com>');
    expect(form.getAll('attachments')).toHaveLength(1);
    open.mockRestore();
  });

  it('a property owner gets No access on Mail', async () => {
    await start(OWNER, '/staff/mail');
    expect(http.history.get.some((r) => r.url === '/pms/mail/account')).toBe(false);
  });
});
