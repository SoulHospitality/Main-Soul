import MockAdapter from 'axios-mock-adapter';
import { api, resetAuthConfig, setRequestLogger } from '../client';
import { guestMe, guestRefresh, guestSignIn, guestSignUp } from './auth';
import { staffChangePassword, staffLogin, staffMe } from './staff';
import { listUnits } from './guest';

let mock: MockAdapter;
beforeAll(() => setRequestLogger(null));
beforeEach(() => {
  mock = new MockAdapter(api);
  resetAuthConfig();
});
afterEach(() => mock.restore());

const staffUser = { id: 7, username: 'amira', email: 'a@soul.co', full_name: 'Amira Hesham', role: 'reservations', is_active: 1, is_first_login: 0, page_access: null };

describe('staff endpoints', () => {
  it('logs in with the identity field the server accepts', async () => {
    mock.onPost('/staff/auth/login', { identity: 'SH-0090', password: 'pw' }).reply(200, { token: 't', user: staffUser, forcePasswordChange: false });
    await expect(staffLogin('SH-0090', 'pw')).resolves.toEqual({ token: 't', user: staffUser, forcePasswordChange: false });
  });

  it('reads the signed-in staff user', async () => {
    mock.onGet('/staff/auth/me').reply(200, { user: staffUser });
    await expect(staffMe()).resolves.toEqual(staffUser);
  });

  it('changes the password with the server field names and returns the new token', async () => {
    mock.onPatch('/staff/auth/change-password', { currentPassword: 'old', newPassword: 'New-pass-123' }).reply(200, { ok: true, user: staffUser, token: 't2' });
    await expect(staffChangePassword('old', 'New-pass-123')).resolves.toMatchObject({ token: 't2' });
  });
});

describe('guest auth endpoints', () => {
  const session = { user: { id: 'u1', email: 'g@x.co', user_metadata: { full_name: 'Guest' } }, accessToken: 'a', refreshToken: 'r' };

  it('signs in', async () => {
    mock.onPost('/auth/sign-in', { email: 'g@x.co', password: 'pw' }).reply(200, session);
    await expect(guestSignIn('g@x.co', 'pw')).resolves.toEqual(session);
  });

  it('signs up with the profile fields', async () => {
    const body = { email: 'g@x.co', password: 'pw', full_name: 'Guest Name', phone: '+201000000000' };
    mock.onPost('/auth/sign-up', body).reply(201, session);
    await expect(guestSignUp(body)).resolves.toEqual(session);
  });

  it('refreshes with the refresh token', async () => {
    mock.onPost('/auth/refresh', { refreshToken: 'r' }).reply(200, { accessToken: 'a2', refreshToken: 'r2' });
    await expect(guestRefresh('r')).resolves.toEqual({ accessToken: 'a2', refreshToken: 'r2' });
  });

  it('reads the guest profile', async () => {
    mock.onGet('/auth/me').reply(200, { user: { id: 'u1', email: 'g@x.co' }, profile: { id: 'u1', email: 'g@x.co', full_name: 'Guest' } });
    await expect(guestMe()).resolves.toMatchObject({ profile: { full_name: 'Guest' } });
  });
});

describe('guest catalogue', () => {
  it('lists published units with the given filters', async () => {
    mock.onGet('/units', { params: { limit: 5 } }).reply(200, { items: [{ id: 'x' }], total: 1 });
    await expect(listUnits({ limit: 5 })).resolves.toMatchObject({ items: [{ id: 'x' }] });
  });
});
