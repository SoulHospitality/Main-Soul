import MockAdapter from 'axios-mock-adapter';
import { api, configureAuth, resetAuthConfig, setRequestLogger } from './client';
import { ApiError, toApiError } from './errors';
import { shouldRetry } from './query-client';

let mock: MockAdapter;

beforeEach(() => {
  mock = new MockAdapter(api);
  resetAuthConfig();
});
afterEach(() => mock.restore());

async function failureOf(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error('expected the request to fail');
}

describe('api client', () => {
  it('talks to the configured server under /api', () => {
    expect(api.defaults.baseURL).toBe('https://soulhospitality.co/api');
    expect(api.defaults.timeout).toBe(20000);
  });

  it('sends the active session token as a Bearer header', async () => {
    configureAuth({ getAccessToken: async () => 'tok-123' });
    mock.onGet('/units').reply((config) => [200, { auth: config.headers?.Authorization }]);
    const res = await api.get('/units');
    expect(res.data.auth).toBe('Bearer tok-123');
  });

  it('sends no Authorization header when signed out', async () => {
    mock.onGet('/units').reply((config) => [200, { auth: config.headers?.Authorization ?? null }]);
    const res = await api.get('/units');
    expect(res.data.auth).toBeNull();
  });

  it('reports a timeout as kind timeout', async () => {
    mock.onGet('/units').timeout();
    const err = await failureOf(api.get('/units'));
    expect(err).toBeInstanceOf(ApiError);
    expect(err.kind).toBe('timeout');
  });

  it('reports no response as kind network', async () => {
    mock.onGet('/units').networkError();
    expect((await failureOf(api.get('/units'))).kind).toBe('network');
  });

  it('keeps the server message and request id', async () => {
    mock.onGet('/units').reply(500, { error: 'Something went wrong. Quote this id if you contact support.', request_id: 'req-9' });
    const err = await failureOf(api.get('/units'));
    expect(err).toMatchObject({ status: 500, kind: 'server', requestId: 'req-9' });
    expect(err.message).toMatch(/Quote this id/);
  });

  it.each([
    [400, 'validation'],
    [401, 'auth'],
    [403, 'forbidden'],
    [404, 'notFound'],
    [409, 'conflict'],
    [423, 'passwordChange'],
    [429, 'rateLimited'],
  ])('maps HTTP %s to kind %s', async (status, kind) => {
    mock.onGet('/x').reply(status, { error: 'nope' });
    const err = await failureOf(api.get('/x'));
    expect(err.kind).toBe(kind);
    expect(err.message).toBe('nope');
  });

  it('on 401 asks the session to recover once, then retries with the new token', async () => {
    let token = 'old';
    const recover = jest.fn(async () => {
      token = 'new';
      return true;
    });
    configureAuth({ getAccessToken: async () => token, onUnauthorized: recover });
    mock.onGet('/bookings/mine').reply((config) =>
      config.headers?.Authorization === 'Bearer new' ? [200, { items: [] }] : [401, { error: 'Invalid token' }],
    );
    const res = await api.get('/bookings/mine');
    expect(res.data).toEqual({ items: [] });
    expect(recover).toHaveBeenCalledTimes(1);
  });

  it('does not loop when the retried request is still 401', async () => {
    const recover = jest.fn(async () => true);
    configureAuth({ getAccessToken: async () => 'x', onUnauthorized: recover });
    mock.onGet('/bookings/mine').reply(401, { error: 'Invalid token' });
    const err = await failureOf(api.get('/bookings/mine'));
    expect(err.kind).toBe('auth');
    expect(recover).toHaveBeenCalledTimes(1);
  });

  it('never asks to recover for the sign-in and refresh calls themselves', async () => {
    const recover = jest.fn(async () => true);
    configureAuth({ getAccessToken: async () => null, onUnauthorized: recover });
    mock.onPost('/auth/refresh').reply(401, { error: 'Invalid refresh token' });
    mock.onPost('/staff/auth/login').reply(401, { error: 'Invalid credentials' });
    await failureOf(api.post('/auth/refresh', {}));
    await failureOf(api.post('/staff/auth/login', {}));
    expect(recover).not.toHaveBeenCalled();
  });

  it('tells the session when the server demands a password change (423)', async () => {
    const onPasswordChangeRequired = jest.fn();
    configureAuth({ getAccessToken: async () => 'x', onPasswordChangeRequired });
    mock.onGet('/pms/dashboard/stats').reply(423, { error: 'Password change required before continuing', forcePasswordChange: true });
    await failureOf(api.get('/pms/dashboard/stats'));
    expect(onPasswordChangeRequired).toHaveBeenCalledTimes(1);
  });

  it('never writes the Authorization header or bodies to the log', async () => {
    const lines: string[] = [];
    setRequestLogger((line) => lines.push(line));
    configureAuth({ getAccessToken: async () => 'secret-token-value' });
    mock.onPost('/auth/sign-in').reply(200, { accessToken: 'secret-access', refreshToken: 'secret-refresh' });
    await api.post('/auth/sign-in', { email: 'a@b.co', password: 'secret-password' });
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join('\n')).not.toMatch(/secret/);
    setRequestLogger(null);
  });
});

describe('toApiError', () => {
  it('wraps unknown throwables', () => {
    const err = toApiError(new Error('boom'));
    expect(err).toBeInstanceOf(ApiError);
    expect(err.kind).toBe('unknown');
  });
});

describe('query retry policy', () => {
  it('retries network, timeout and server errors up to twice', () => {
    for (const kind of ['network', 'timeout', 'server'] as const) {
      const e = new ApiError('x', { kind });
      expect(shouldRetry(0, e)).toBe(true);
      expect(shouldRetry(1, e)).toBe(true);
      expect(shouldRetry(2, e)).toBe(false);
    }
  });

  it('never retries what the server refused (4xx)', () => {
    for (const kind of ['validation', 'auth', 'forbidden', 'notFound', 'conflict', 'passwordChange', 'rateLimited'] as const) {
      expect(shouldRetry(0, new ApiError('x', { kind }))).toBe(false);
    }
  });
});
