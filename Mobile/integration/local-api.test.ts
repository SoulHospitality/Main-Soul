/**
 * Integration tests against a LOCAL copy of the real server (never production):
 *   node <scratchpad>/localpg/local-server.js   → http://127.0.0.1:5055, synthetic accounts only
 *   EXPO_PUBLIC_API_URL=http://127.0.0.1:5055 npx jest --runInBand --testPathIgnorePatterns=/node_modules/ integration
 */
import { io } from 'socket.io-client';
import { api, setRequestLogger } from '@/api/client';
import { staffMe } from '@/api/endpoints/staff';
import { env } from '@/config/env';
import { useSession } from '@/auth/session-store';
import {
  changeStaffPassword,
  installSession,
  OwnerAccountError,
  signInGuest,
  signInStaff,
  signOut,
  signUpGuest,
} from '@/auth/session-service';
import { tokenStorage } from '@/auth/token-storage';

const mockStore = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'x',
  getItemAsync: jest.fn(async (k: string) => mockStore.get(k) ?? null),
  setItemAsync: jest.fn(async (k: string, v: string) => void mockStore.set(k, v)),
  deleteItemAsync: jest.fn(async (k: string) => void mockStore.delete(k)),
}));

const PASS = 'Local-Test-Pass-1';
jest.setTimeout(30_000);

beforeAll(() => {
  if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(env.apiUrl)) throw new Error(`Integration tests run only against a local server, got ${env.apiUrl}`);
  setRequestLogger(null);
  installSession();
});
beforeEach(async () => {
  await signOut('manual');
  mockStore.clear();
});

describe('against the local server', () => {
  it('talks to the local server', async () => {
    const res = await api.get('/health');
    expect(res.data.ok).toBe(true);
  });

  it('staff: valid sign-in, then /me', async () => {
    await signInStaff('mobile.reservations', PASS);
    expect(useSession.getState()).toMatchObject({ status: 'staff', staffUser: { role: 'reservations' } });
    await expect(staffMe()).resolves.toMatchObject({ username: 'mobile.reservations' });
  });

  it('staff: wrong password is refused with the server message', async () => {
    await expect(signInStaff('mobile.reservations', 'wrong-password')).rejects.toMatchObject({ kind: 'auth', message: 'Invalid credentials' });
    expect(mockStore.size).toBe(0);
  });

  it('owner accounts are refused and nothing is stored', async () => {
    await expect(signInStaff('mobile.owner', PASS)).rejects.toBeInstanceOf(OwnerAccountError);
    expect(await tokenStorage.get('staffToken')).toBeNull();
  });

  it('first login: the server answers 423 until the password changes; the old token stops working', async () => {
    await signInStaff('mobile.newbie', PASS);
    expect(useSession.getState().mustChangePassword).toBe(true);
    const oldToken = await tokenStorage.get('staffToken');
    await expect(api.get('/pms/units')).rejects.toMatchObject({ kind: 'passwordChange' });
    await changeStaffPassword(PASS, 'Local-Test-Pass-2!x');
    expect(useSession.getState().mustChangePassword).toBe(false);
    await expect(api.get('/pms/units')).resolves.toMatchObject({ status: 200 });
    const res = await fetch(`${env.apiUrl}/api/staff/auth/me`, { headers: { Authorization: `Bearer ${oldToken}` } });
    expect(res.status).toBe(401);
  });

  it('guest: sign-up, /me, refresh to a new pair', async () => {
    const email = `guest.${Date.now()}@example.test`;
    await signUpGuest({ email, password: 'Guest-Test-Pass-1!', full_name: 'Test Guest' });
    expect(useSession.getState()).toMatchObject({ status: 'guest', guestUser: { email } });
    const me = await api.get('/auth/me');
    expect(me.data.profile).toMatchObject({ email, full_name: 'Test Guest' });
    const refresh = await tokenStorage.get('guestRefresh');
    const next = await api.post('/auth/refresh', { refreshToken: refresh });
    expect(next.data.accessToken).toEqual(expect.any(String));
    await signOut('manual');
    await signInGuest(email, 'Guest-Test-Pass-1!');
    expect(useSession.getState().status).toBe('guest');
  });

  it('role separation: a guest token cannot use staff endpoints, a staff token cannot use guest ones', async () => {
    const email = `guest.sep.${Date.now()}@example.test`;
    await signUpGuest({ email, password: 'Guest-Test-Pass-1!', full_name: 'Sep Guest' });
    const guestToken = await tokenStorage.get('guestAccess');
    const asGuest = await fetch(`${env.apiUrl}/api/pms/units`, { headers: { Authorization: `Bearer ${guestToken}` } });
    expect(asGuest.status).toBe(401);
    await signInStaff('mobile.reservations', PASS);
    const staffToken = await tokenStorage.get('staffToken');
    const asStaff = await fetch(`${env.apiUrl}/api/auth/me`, { headers: { Authorization: `Bearer ${staffToken}` } });
    expect(asStaff.status).toBe(401);
  });

  it('socket: a staff token connects, a guest token is refused', async () => {
    await signInStaff('mobile.reservations', PASS);
    const staffToken = await tokenStorage.get('staffToken');
    const ok = io(env.apiUrl, { transports: ['websocket'], auth: { token: staffToken }, reconnection: false });
    await new Promise<void>((resolve, reject) => {
      ok.on('connect', () => resolve());
      ok.on('connect_error', reject);
    });
    ok.disconnect();

    const email = `guest.sock.${Date.now()}@example.test`;
    await signUpGuest({ email, password: 'Guest-Test-Pass-1!', full_name: 'Sock Guest' });
    const guestToken = await tokenStorage.get('guestAccess');
    const refused = io(env.apiUrl, { transports: ['websocket'], auth: { token: guestToken }, reconnection: false });
    const err = await new Promise<Error>((resolve) => refused.on('connect_error', resolve));
    expect(err.message).toBe('Unauthorized');
    refused.disconnect();
  });
});
