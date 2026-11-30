/**
 * Read-only production smoke test (no real accounts, nothing written):
 *   PRODUCTION_SMOKE=1 npm run test:integration -- production-smoke
 * One public catalogue read and one sign-in attempt with a username that does not exist.
 */
import { api, setRequestLogger } from '@/api/client';
import { listUnits } from '@/api/endpoints/guest';
import { staffLogin } from '@/api/endpoints/staff';
import { env } from '@/config/env';

const run = process.env.PRODUCTION_SMOKE === '1' ? describe : describe.skip;

run('production (read-only)', () => {
  beforeAll(() => setRequestLogger(null));

  it('uses the production API address', () => {
    expect(env.apiUrl).toBe('https://soulhospitality.co');
    expect(api.defaults.baseURL).toBe('https://soulhospitality.co/api');
  });

  it('reads the public unit catalogue through the app client', async () => {
    const page = await listUnits({ limit: 3 });
    expect(Array.isArray(page.items)).toBe(true);
    expect(typeof page.total).toBe('number');
  });

  it('a sign-in for an account that does not exist is refused with 401', async () => {
    await expect(staffLogin('mobile-smoke-no-such-user', 'not-a-password')).rejects.toMatchObject({ kind: 'auth', message: 'Invalid credentials' });
  });
});
