/**
 * Week 3: the server, not the app, decides what each staff member may do. Run against a LOCAL copy of the
 * server (synthetic accounts: mobile.admin, mobile.reservations, mobile.ops, mobile.marketing, mobile.readonly):
 *   EXPO_PUBLIC_API_URL=http://127.0.0.1:5055 npm run test:integration -- staff-pms
 */
import { api, setRequestLogger } from '@/api/client';
import { addChatNote, dashboardStats, handOverStay, listLeads, listPmsUnits, listReservations, sendChatReply, setUnitPublished } from '@/api/endpoints/pms';
import { installSession, signInStaff, signOut } from '@/auth/session-service';
import { env } from '@/config/env';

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

const as = (username: string) => signInStaff(username, PASS);

describe('server-side authorisation of the staff PMS', () => {
  it('the CEO reads every Week 3 area, and the dashboard includes finance', async () => {
    await as('mobile.admin');
    const stats = await dashboardStats();
    expect(stats.finance).not.toBeNull();
    await expect(listReservations()).resolves.toEqual(expect.any(Array));
    const units = await listPmsUnits({});
    expect(units.map((u) => u.slug)).toContain('test-stay');
  });

  it('dashboard: role-based staff without the Dashboard page are refused by the server', async () => {
    for (const u of ['mobile.ops', 'mobile.reservations', 'mobile.marketing', 'mobile.readonly']) {
      await signOut('manual');
      await as(u);
      await expect(dashboardStats()).rejects.toMatchObject({ kind: 'forbidden' });
    }
  });

  it('dashboard: an individual grant opens it, without money for non-finance roles', async () => {
    await as('mobile.dashops');
    const stats = await dashboardStats();
    expect(stats.finance).toBeNull();
    expect(stats.kpis).not.toHaveProperty('adr');
  });

  it('dashboard: a finance role with the grant gets the finance KPIs', async () => {
    await as('mobile.finance');
    const stats = await dashboardStats();
    expect(stats.kpis).toHaveProperty('adr');
  });

  it('dashboard: an owner token is refused by a direct request', async () => {
    const { data } = await api.post('/staff/auth/login', { identity: 'mobile.owner', password: PASS });
    // Plain fetch: the app's API client would replace the header with its own (signed-out) session.
    const res = await fetch(`${env.apiUrl}/api/pms/dashboard/stats`, { headers: { Authorization: `Bearer ${data.token}` } });
    expect(res.status).toBe(403);
  });

  it('marketing may read units but the server refuses publishing', async () => {
    await as('mobile.marketing');
    const [unit] = await listPmsUnits({ search: 'Test stay' });
    expect(unit).toBeDefined();
    await expect(setUnitPublished(unit!.id, false)).rejects.toMatchObject({ kind: 'forbidden' });
  });

  it('reservations staff cannot run an operations check-in', async () => {
    await as('mobile.reservations');
    await expect(handOverStay(999999, 'keys given')).rejects.toMatchObject({ kind: 'forbidden' });
  });

  it('a read-only access map: reading works, every write is refused', async () => {
    await as('mobile.readonly');
    await expect(listReservations()).resolves.toEqual(expect.any(Array));
    await expect(sendChatReply(1, 'hello')).rejects.toMatchObject({ kind: 'forbidden', message: 'You have read-only access to this page.' });
    await expect(addChatNote(1, 'note')).rejects.toMatchObject({ kind: 'forbidden' });
    await expect(listLeads({})).rejects.toMatchObject({ kind: 'forbidden' });
    const [unit] = await listPmsUnits({ search: 'Test stay' });
    await expect(setUnitPublished(unit!.id, false)).rejects.toMatchObject({ kind: 'forbidden' });
  });
});
