import MockAdapter from 'axios-mock-adapter';
import { api, setRequestLogger } from '@/api/client';
import { queryClient } from '@/api/query-client';
import { tokenStorage, TOKEN_KEYS } from './token-storage';
import { useSession } from './session-store';
import {
  changeStaffPassword,
  OwnerAccountError,
  installSession,
  rememberedSignIn,
  restoreSession,
  signIn,
  signInGuest,
  signInStaff,
  signOut,
  signUpGuest,
} from './session-service';

const mockSecure = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'WHEN_UNLOCKED_THIS_DEVICE_ONLY',
  isAvailableAsync: jest.fn(async () => true),
  getItemAsync: jest.fn(async (k: string) => mockSecure.get(k) ?? null),
  setItemAsync: jest.fn(async (k: string, v: string) => void mockSecure.set(k, v)),
  deleteItemAsync: jest.fn(async (k: string) => void mockSecure.delete(k)),
}));
// eslint-disable-next-line @typescript-eslint/no-require-imports
const SecureStore = require('expo-secure-store');

let mock: MockAdapter;
const staff = { id: 7, username: 'amira', email: 'a@soul.co', full_name: 'Amira Hesham', role: 'reservations', is_first_login: 0, page_access: null };
const owner = { ...staff, id: 99, role: 'owner', full_name: 'Unit Owner' };
const guestSession = { user: { id: 'g1', email: 'g@x.co', user_metadata: { full_name: 'Guest' } }, accessToken: 'ga-1', refreshToken: 'gr-1' };

beforeAll(() => {
  setRequestLogger(null);
  installSession();
});
beforeEach(async () => {
  tokenStorage.setPersistSession(true);
  await tokenStorage.clearCredentials();
  mockSecure.clear();
  jest.clearAllMocks();
  mock = new MockAdapter(api);
  useSession.setState(useSession.getInitialState());
});
afterEach(() => mock.restore());

describe('token storage', () => {
  it('writes tokens only through SecureStore, device-only', async () => {
    await tokenStorage.set('staffToken', 'abc');
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith(TOKEN_KEYS.staffToken, 'abc', { keychainAccessible: 'WHEN_UNLOCKED_THIS_DEVICE_ONLY' });
    await expect(tokenStorage.get('staffToken')).resolves.toBe('abc');
  });

  it('refuses to store an empty token', async () => {
    await expect(tokenStorage.set('guestAccess', '')).rejects.toThrow(/empty/);
  });
});

describe('staff sign-in', () => {
  it('stores the token and enters staff mode', async () => {
    mock.onPost('/staff/auth/login').reply(200, { token: 'st-1', user: staff, forcePasswordChange: false });
    await signInStaff('amira', 'pw');
    expect(mockSecure.get(TOKEN_KEYS.staffToken)).toBe('st-1');
    expect(useSession.getState()).toMatchObject({ status: 'staff', staffUser: { id: 7 }, mustChangePassword: false });
  });

  it('flags a required password change', async () => {
    mock.onPost('/staff/auth/login').reply(200, { token: 'st-1', user: staff, forcePasswordChange: true });
    await signInStaff('amira', 'pw');
    expect(useSession.getState().mustChangePassword).toBe(true);
  });

  it('refuses property-owner accounts and stores nothing', async () => {
    mock.onPost('/staff/auth/login').reply(200, { token: 'own-1', user: owner, forcePasswordChange: false });
    await expect(signInStaff('0100', 'pw')).rejects.toBeInstanceOf(OwnerAccountError);
    expect(mockSecure.size).toBe(0);
    expect(useSession.getState().status).toBe('signedOut');
  });

  it('passes the server message through on wrong credentials', async () => {
    mock.onPost('/staff/auth/login').reply(401, { error: 'Invalid credentials' });
    await expect(signInStaff('amira', 'bad')).rejects.toMatchObject({ kind: 'auth', message: 'Invalid credentials' });
    expect(mockSecure.size).toBe(0);
  });
});

describe('guest sign-in and sign-up', () => {
  it('stores access and refresh tokens', async () => {
    mock.onPost('/auth/sign-in').reply(200, guestSession);
    await signInGuest('g@x.co', 'pw');
    expect(mockSecure.get(TOKEN_KEYS.guestAccess)).toBe('ga-1');
    expect(mockSecure.get(TOKEN_KEYS.guestRefresh)).toBe('gr-1');
    expect(useSession.getState()).toMatchObject({ status: 'guest', guestUser: { email: 'g@x.co' } });
  });

  it('signs up and is signed in', async () => {
    mock.onPost('/auth/sign-up').reply(201, guestSession);
    await signUpGuest({ email: 'g@x.co', password: 'pw', full_name: 'Guest' });
    expect(useSession.getState().status).toBe('guest');
  });
});

describe('sign-out', () => {
  it('clears every token and the cached server data', async () => {
    mockSecure.set(TOKEN_KEYS.staffToken, 's');
    mockSecure.set(TOKEN_KEYS.guestAccess, 'a');
    mockSecure.set(TOKEN_KEYS.guestRefresh, 'r');
    queryClient.setQueryData(['x'], 1);
    await signOut('manual');
    expect([...mockSecure.keys()].filter((k) => Object.values(TOKEN_KEYS).includes(k as never))).toEqual([]);
    expect(queryClient.getQueryData(['x'])).toBeUndefined();
    expect(useSession.getState()).toMatchObject({ status: 'signedOut', signedOutReason: 'manual' });
  });
});

describe('restore on launch', () => {
  it('restores a valid staff session', async () => {
    mockSecure.set(TOKEN_KEYS.mode, 'staff');
    mockSecure.set(TOKEN_KEYS.staffToken, 's');
    mock.onGet('/staff/auth/me').reply(200, { user: staff });
    await restoreSession();
    expect(useSession.getState()).toMatchObject({ status: 'staff', staffUser: { id: 7 }, offline: false });
  });

  it('signs out with "expired" when the staff token was revoked', async () => {
    mockSecure.set(TOKEN_KEYS.mode, 'staff');
    mockSecure.set(TOKEN_KEYS.staffToken, 's');
    mock.onGet('/staff/auth/me').reply(401, { error: 'Session expired. Please sign in again.' });
    await restoreSession();
    expect(useSession.getState()).toMatchObject({ status: 'signedOut', signedOutReason: 'expired' });
    expect(mockSecure.has(TOKEN_KEYS.staffToken)).toBe(false);
  });

  it('keeps session when /me fails with network error', async () => {
    mockSecure.set(TOKEN_KEYS.mode, 'staff');
    mockSecure.set(TOKEN_KEYS.staffToken, 's');
    mockSecure.set(TOKEN_KEYS.staffUser, JSON.stringify(staff));
    mock.onGet('/staff/auth/me').networkError();
    await restoreSession();
    expect(useSession.getState()).toMatchObject({ status: 'staff', offline: true, staffUser: { id: 7 } });
    expect(mockSecure.get(TOKEN_KEYS.staffToken)).toBe('s');
  });

  it('signs an owner out on restore', async () => {
    mockSecure.set(TOKEN_KEYS.mode, 'staff');
    mockSecure.set(TOKEN_KEYS.staffToken, 's');
    mock.onGet('/staff/auth/me').reply(200, { user: owner });
    await restoreSession();
    expect(useSession.getState()).toMatchObject({ status: 'signedOut', signedOutReason: 'owner' });
  });

  it('starts signed out in guest mode with no tokens', async () => {
    mockSecure.set(TOKEN_KEYS.mode, 'guest');
    await restoreSession();
    expect(useSession.getState()).toMatchObject({ status: 'signedOut', mode: 'guest' });
  });
});

describe('expired tokens during use', () => {
  it('staff 401 signs out with "expired"', async () => {
    mock.onPost('/staff/auth/login').reply(200, { token: 'st-1', user: staff, forcePasswordChange: false });
    await signInStaff('amira', 'pw');
    mock.onGet('/pms/dashboard/stats').reply(401, { error: 'Session expired. Please sign in again.' });
    await expect(api.get('/pms/dashboard/stats')).rejects.toMatchObject({ kind: 'auth' });
    expect(useSession.getState()).toMatchObject({ status: 'signedOut', signedOutReason: 'expired' });
  });

  it('guest 401 refreshes once and retries with the new token', async () => {
    mock.onPost('/auth/sign-in').reply(200, guestSession);
    await signInGuest('g@x.co', 'pw');
    mock.onPost('/auth/refresh', { refreshToken: 'gr-1' }).reply(200, { accessToken: 'ga-2', refreshToken: 'gr-2' });
    mock.onGet('/bookings/mine').reply((c) => (c.headers?.Authorization === 'Bearer ga-2' ? [200, { items: [] }] : [401, { error: 'Invalid token' }]));
    await expect(api.get('/bookings/mine')).resolves.toMatchObject({ data: { items: [] } });
    expect(mockSecure.get(TOKEN_KEYS.guestRefresh)).toBe('gr-2');
  });

  it('refreshes once for concurrent 401s', async () => {
    mock.onPost('/auth/sign-in').reply(200, guestSession);
    await signInGuest('g@x.co', 'pw');
    let refreshCalls = 0;
    mock.onPost('/auth/refresh').reply(async () => {
      refreshCalls += 1;
      await new Promise((r) => setTimeout(r, 20));
      return [200, { accessToken: 'ga-2', refreshToken: 'gr-2' }];
    });
    mock.onGet(/\/guest-thing\/\d/).reply((c) => (c.headers?.Authorization === 'Bearer ga-2' ? [200, { ok: true }] : [401, { error: 'Invalid token' }]));
    const results = await Promise.all([1, 2, 3].map((n) => api.get(`/guest-thing/${n}`)));
    expect(results.map((r) => r.data.ok)).toEqual([true, true, true]);
    expect(refreshCalls).toBe(1);
  });

  it('a failed refresh signs the guest out', async () => {
    mock.onPost('/auth/sign-in').reply(200, guestSession);
    await signInGuest('g@x.co', 'pw');
    mock.onPost('/auth/refresh').reply(401, { error: 'Invalid refresh token' });
    mock.onGet('/bookings/mine').reply(401, { error: 'Invalid token' });
    await expect(api.get('/bookings/mine')).rejects.toMatchObject({ kind: 'auth' });
    expect(useSession.getState()).toMatchObject({ status: 'signedOut', signedOutReason: 'expired' });
    expect(mockSecure.has(TOKEN_KEYS.guestRefresh)).toBe(false);
  });

  it('423 sets mustChangePassword', async () => {
    mock.onPost('/staff/auth/login').reply(200, { token: 'st-1', user: staff, forcePasswordChange: false });
    await signInStaff('amira', 'pw');
    mock.onGet('/pms/units').reply(423, { error: 'Password change required before continuing', forcePasswordChange: true });
    await expect(api.get('/pms/units')).rejects.toMatchObject({ kind: 'passwordChange' });
    expect(useSession.getState().mustChangePassword).toBe(true);
  });
});

describe('staff password change', () => {
  it('stores the new token the server returns and reloads the user', async () => {
    mock.onPost('/staff/auth/login').reply(200, { token: 'st-1', user: staff, forcePasswordChange: true });
    await signInStaff('amira', 'pw');
    mock.onPatch('/staff/auth/change-password').reply(200, { ok: true, user: { ...staff, page_access: undefined }, token: 'st-2' });
    mock.onGet('/staff/auth/me').reply((c) => (c.headers?.Authorization === 'Bearer st-2' ? [200, { user: { ...staff, page_access: { inbox: { level: 'read' } } } }] : [401, {}]));
    await changeStaffPassword('pw', 'New-pass-123');
    expect(mockSecure.get(TOKEN_KEYS.staffToken)).toBe('st-2');
    expect(useSession.getState()).toMatchObject({ mustChangePassword: false, staffUser: { page_access: { inbox: { level: 'read' } } } });
  });
});

describe('final review fixes', () => {
  it('restores a guest with their profile, so Profile shows them signed in', async () => {
    mockSecure.set(TOKEN_KEYS.mode, 'guest');
    mockSecure.set(TOKEN_KEYS.guestAccess, 'ga');
    mockSecure.set(TOKEN_KEYS.guestRefresh, 'gr');
    mockSecure.set(TOKEN_KEYS.guestUser, JSON.stringify(guestSession.user));
    await restoreSession();
    expect(useSession.getState()).toMatchObject({ status: 'guest', guestUser: { email: 'g@x.co' } });
  });

  it('keeps the guest signed in when the refresh fails for network reasons', async () => {
    mock.onPost('/auth/sign-in').reply(200, guestSession);
    await signInGuest('g@x.co', 'pw');
    mock.onPost('/auth/refresh').networkError();
    mock.onGet('/bookings/mine').reply(401, { error: 'Invalid token' });
    await expect(api.get('/bookings/mine')).rejects.toMatchObject({ kind: 'auth' });
    expect(useSession.getState().status).toBe('guest');
    expect(mockSecure.get(TOKEN_KEYS.guestRefresh)).toBe('gr-1');
  });

  it('keeps the guest signed in when the refresh is rate-limited', async () => {
    mock.onPost('/auth/sign-in').reply(200, guestSession);
    await signInGuest('g@x.co', 'pw');
    mock.onPost('/auth/refresh').reply(429, { error: 'Too many session refreshes. Try again later.' });
    mock.onGet('/bookings/mine').reply(401, { error: 'Invalid token' });
    await expect(api.get('/bookings/mine')).rejects.toBeDefined();
    expect(useSession.getState().status).toBe('guest');
    expect(mockSecure.get(TOKEN_KEYS.guestRefresh)).toBe('gr-1');
  });

  it('keeps a staff session at launch when /me is rate-limited', async () => {
    mockSecure.set(TOKEN_KEYS.mode, 'staff');
    mockSecure.set(TOKEN_KEYS.staffToken, 's');
    mockSecure.set(TOKEN_KEYS.staffUser, JSON.stringify(staff));
    mock.onGet('/staff/auth/me').reply(429, { error: 'Too many requests' });
    await restoreSession();
    expect(useSession.getState()).toMatchObject({ status: 'staff', offline: true });
    expect(mockSecure.get(TOKEN_KEYS.staffToken)).toBe('s');
  });

  it('a refresh that finishes after sign-out does not bring the tokens back', async () => {
    mock.onPost('/auth/sign-in').reply(200, guestSession);
    await signInGuest('g@x.co', 'pw');
    let release!: () => void;
    mock.onPost('/auth/refresh').reply(() => new Promise((r) => (release = () => r([200, { accessToken: 'late-a', refreshToken: 'late-r' }]))));
    mock.onGet('/bookings/mine').reply(401, { error: 'Invalid token' });
    const pending = api.get('/bookings/mine').catch(() => null);
    await new Promise((r) => setTimeout(r, 10));
    await signOut('manual');
    release();
    await pending;
    expect(mockSecure.has(TOKEN_KEYS.guestAccess)).toBe(false);
    expect(mockSecure.has(TOKEN_KEYS.guestRefresh)).toBe(false);
    expect(useSession.getState().status).toBe('signedOut');
  });

  it('a successful password change unblocks the user even if the follow-up /me fails', async () => {
    mock.onPost('/staff/auth/login').reply(200, { token: 'st-1', user: staff, forcePasswordChange: true });
    await signInStaff('amira', 'pw');
    mock.onPatch('/staff/auth/change-password').reply(200, { ok: true, user: staff, token: 'st-2' });
    mock.onGet('/staff/auth/me').networkError();
    await changeStaffPassword('pw', 'New-pass-123');
    expect(mockSecure.get(TOKEN_KEYS.staffToken)).toBe('st-2');
    expect(useSession.getState()).toMatchObject({ mustChangePassword: false, staffUser: { id: 7 } });
  });
});

describe('remember me', () => {
  it('on (the default): the session stays on the device and the email is filled in next time', async () => {
    mock.onPost('/staff/auth/login').reply(200, { token: 'st-1', user: staff, forcePasswordChange: false });
    await expect(signIn('amira', 'pw', { remember: true })).resolves.toBe('staff');
    expect(mockSecure.get(TOKEN_KEYS.staffToken)).toBe('st-1');
    expect(tokenStorage.isSessionPersisted()).toBe(true);
    await expect(rememberedSignIn()).resolves.toEqual({ remember: true, identity: 'amira' });
    expect([...mockSecure.values()]).not.toContain('pw');
  });

  it('off: the session works now but never reaches the device, so closing the app signs out', async () => {
    mock.onPost('/auth/sign-in').reply(200, guestSession);
    await expect(signIn('g@x.co', 'pw', { remember: false })).resolves.toBe('guest');
    expect(useSession.getState().status).toBe('guest');
    await expect(tokenStorage.get('guestAccess')).resolves.toBe('ga-1'); // this run of the app
    for (const key of [TOKEN_KEYS.guestAccess, TOKEN_KEYS.guestRefresh, TOKEN_KEYS.guestUser]) expect(mockSecure.has(key)).toBe(false);
    expect(tokenStorage.isSessionPersisted()).toBe(false);
    await expect(rememberedSignIn()).resolves.toEqual({ remember: false, identity: '' });
    // A new launch reads only the device: nothing there, so it starts signed out.
    await tokenStorage.clearCredentials();
    await restoreSession();
    expect(useSession.getState().status).toBe('signedOut');
  });

  it('off, then on again: the old remembered email is forgotten and the new one kept', async () => {
    mock.onPost('/staff/auth/login').reply(200, { token: 'st-1', user: staff, forcePasswordChange: false });
    await signIn('amira', 'pw', { remember: true });
    await signOut();
    await signIn('amira', 'pw', { remember: false });
    expect(mockSecure.has(TOKEN_KEYS.lastIdentity)).toBe(false);
    expect(mockSecure.has(TOKEN_KEYS.staffToken)).toBe(false);
    await signOut();
    await signIn('amira', 'pw', { remember: true });
    expect(mockSecure.get(TOKEN_KEYS.staffToken)).toBe('st-1');
  });

  it('a refreshed guest token stays in memory when Remember me is off', async () => {
    mock.onPost('/auth/sign-in').reply(200, guestSession);
    await signIn('g@x.co', 'pw', { remember: false });
    await tokenStorage.set('guestAccess', 'ga-2');
    expect(mockSecure.has(TOKEN_KEYS.guestAccess)).toBe(false);
    await expect(tokenStorage.get('guestAccess')).resolves.toBe('ga-2');
  });
});
