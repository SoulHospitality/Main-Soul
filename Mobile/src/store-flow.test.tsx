import { configure, fireEvent, screen, waitFor } from '@testing-library/react-native';
import MockAdapter from 'axios-mock-adapter';
import { renderRouter } from 'expo-router/testing-library';
import { api, setRequestLogger } from '@/api/client';
import { queryClient } from '@/api/query-client';
import { useSession } from '@/auth/session-store';
import { APP } from '@/test-utils/routes';

/** Pages the app stores require (account deletion, policies) and the website pages the app now shows itself. */

configure({ asyncUtilTimeout: 8000 });
jest.setTimeout(30000);

const mockStore = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'x',
  getItemAsync: jest.fn(async (k: string) => mockStore.get(k) ?? null),
  setItemAsync: jest.fn(async (k: string, v: string) => void mockStore.set(k, v)),
  deleteItemAsync: jest.fn(async (k: string) => void mockStore.delete(k)),
}));
jest.mock('socket.io-client', () => ({ io: () => ({ on() { return this; }, off() { return this; }, connect() { return this; }, disconnect() { return this; }, removeAllListeners() { return this; } }) }));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn(async () => ({ type: 'opened' })), openAuthSessionAsync: jest.fn() }));
jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: 'file:///cv.pdf', name: 'cv.pdf', mimeType: 'application/pdf' }] })),
}));

const guestUser = { id: 'g1', email: 'g@x.co', user_metadata: { full_name: 'Guest Person' } };

let http: MockAdapter;
beforeAll(() => setRequestLogger(null));
beforeEach(() => {
  mockStore.clear();
  queryClient.clear();
  useSession.setState(useSession.getInitialState());
  http = new MockAdapter(api);
  http.onGet('/projects/catalog').reply(200, { success: true, data: { destinations: ['North Coast'], projectsByDestination: { 'North Coast': ['GAIA'] }, items: [] } });
  http.onGet('/chat/config').reply(200, { enabled: false });
});
afterEach(() => http.restore());

function signedInGuest() {
  mockStore.set('soul.mode', 'guest');
  mockStore.set('soul.guest.access', 'ga');
  mockStore.set('soul.guest.refresh', 'gr');
  mockStore.set('soul.guest.user', JSON.stringify(guestUser));
  http.onGet('/auth/me').reply(200, { user: guestUser, profile: { id: 'g1', email: 'g@x.co', full_name: 'Guest Person' } });
  http.onGet('/wishlist').reply(200, { items: [] });
  http.onGet('/bookings/mine').reply(200, { items: [] });
}

describe('account deletion (store requirement)', () => {
  it('Profile links to it; typing DELETE removes the account and signs the guest out', async () => {
    signedInGuest();
    http.onPost('/auth/account/delete').reply(200, { ok: true });
    await renderRouter(APP, { initialUrl: '/guest/profile' });
    await fireEvent.press(await screen.findByText('Delete your account'));
    const button = await screen.findByRole('button', { name: /Delete my account/ });
    await fireEvent.press(button);
    expect(http.history.post.filter((r) => r.url === '/auth/account/delete')).toHaveLength(0);
    await fireEvent.changeText(screen.getByLabelText(/Type DELETE/i), 'delete');
    await fireEvent.press(screen.getByRole('button', { name: /Delete my account/ }));
    await waitFor(() => expect(http.history.post.filter((r) => r.url === '/auth/account/delete')).toHaveLength(1));
    expect(JSON.parse(http.history.post.find((r) => r.url === '/auth/account/delete')!.data)).toEqual({ confirm: 'delete' });
    await waitFor(() => expect(mockStore.has('soul.guest.access')).toBe(false));
  });

  it('signed out, it explains how to sign in first', async () => {
    await renderRouter(APP, { initialUrl: '/guest/delete-account' });
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Delete my account/ })).toBeNull();
  });
});

describe('website pages inside the app', () => {
  it('policies show the website text and link to each other', async () => {
    await renderRouter(APP, { initialUrl: '/guest/legal/terms' });
    expect(await screen.findByText('Our service')).toBeTruthy();
    await fireEvent.press(screen.getByText('Privacy Policy'));
    expect(await screen.findAllByText('Privacy Policy')).toBeTruthy();
  });

  it('forgot password sends the reset email from the app', async () => {
    http.onPost('/auth/forgot-password').reply(200, { ok: true });
    await renderRouter(APP, { initialUrl: '/forgot-password' });
    await fireEvent.changeText(await screen.findByLabelText(/email/i), 'g@x.co');
    await fireEvent.press(screen.getByRole('button', { name: /Send reset link/ }));
    expect(await screen.findByText(/reset link is on its way/)).toBeTruthy();
    expect(JSON.parse(http.history.post[0]!.data)).toEqual({ email: 'g@x.co' });
  });

  it('become a host sends the same request the website sends', async () => {
    http.onPost('/host-requests').reply(201, { ok: true });
    await renderRouter(APP, { initialUrl: '/guest/host' });
    await fireEvent.changeText(await screen.findByLabelText(/full name/i), 'Owner One');
    await fireEvent.changeText(screen.getByLabelText(/email/i), 'owner@x.co');
    await fireEvent.changeText(screen.getByLabelText(/phone/i), '1000000000');
    await fireEvent.press(await screen.findByText('North Coast'));
    await fireEvent.press(await screen.findByText('GAIA'));
    await fireEvent.press(screen.getByText('Chalet'));
    await fireEvent.press(screen.getByText('Fully Furnished'));
    await fireEvent.press(screen.getByText('Anytime'));
    await fireEvent.press(screen.getByRole('button', { name: /Request contact/ }));
    expect(await screen.findByText(/our team will contact you soon/)).toBeTruthy();
    expect(JSON.parse(http.history.post.find((r) => r.url === '/host-requests')!.data)).toMatchObject({
      full_name: 'Owner One', email: 'owner@x.co', country_code: '+20', phone: '1000000000', destination: 'North Coast', project: 'GAIA',
      property_type: 'Chalet', furnishing_status: 'Fully Furnished', preferred_contact_time: 'Anytime',
    });
  });

  it('careers shows each job’s name and description; applying needs name, phone, email and a CV', async () => {
    http.onGet('/recruitment/jobs').reply(200, { items: [{ id: 3, title: 'Guest Relations', description: 'Welcome our guests.', department: 'Ops', location: 'Cairo' }] });
    http.onPost('/recruitment/apply').reply(201, { ok: true });
    await renderRouter(APP, { initialUrl: '/guest/careers' });
    expect(await screen.findByText('Guest Relations')).toBeTruthy();
    expect(screen.getByText('Welcome our guests.')).toBeTruthy();
    expect(screen.queryByText(/Ops · Cairo/)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: /Apply Now/ }));
    await fireEvent.changeText(screen.getByLabelText(/full name/i), 'Sara Ali');
    await fireEvent.changeText(screen.getByLabelText(/email/i), 'sara@x.co');
    await fireEvent.press(screen.getByRole('button', { name: /CV|resume/i }));
    // No phone number yet: the application can't be sent.
    expect(await screen.findByRole('button', { name: /^Submit/ })).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText(/phone/i), '0100 123 4567');
    await fireEvent.press(screen.getByRole('button', { name: /^Submit/ }));
    await waitFor(() => expect(http.history.post.filter((r) => r.url === '/recruitment/apply')).toHaveLength(1));
  });
});
