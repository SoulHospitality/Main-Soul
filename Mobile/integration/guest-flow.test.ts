/**
 * Week 2 guest flow against a LOCAL copy of the server (synthetic stay 'test-stay', card session 'TEST-CARD-1').
 *   EXPO_PUBLIC_API_URL=http://127.0.0.1:5055 npm run test:integration -- guest-flow
 */
import { setRequestLogger } from '@/api/client';
import { guestMe } from '@/api/endpoints/auth';
import { cardSessionStatus, createBooking, getQuote, getUnit, listUnits, myBookings, validatePromo } from '@/api/endpoints/guest';
import { installSession, signOut, signUpGuest } from '@/auth/session-service';
import { addDays, todayInCairo } from '@/booking/stay';
import { env } from '@/config/env';

const mockStore = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'x',
  getItemAsync: jest.fn(async (k: string) => mockStore.get(k) ?? null),
  setItemAsync: jest.fn(async (k: string, v: string) => void mockStore.set(k, v)),
  deleteItemAsync: jest.fn(async (k: string) => void mockStore.delete(k)),
}));
jest.setTimeout(30_000);

const checkin = addDays(todayInCairo(), 30);
const checkout = addDays(todayInCairo(), 33);

beforeAll(() => {
  if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(env.apiUrl)) throw new Error(`Integration tests run only against a local server, got ${env.apiUrl}`);
  setRequestLogger(null);
  installSession();
});
beforeEach(async () => {
  await signOut('manual');
  mockStore.clear();
});

describe('guest flow against the local server', () => {
  it('browses the catalogue and a stay without an account', async () => {
    const page = await listUnits({ limit: 5 });
    expect(page.items.map((u) => u.slug)).toContain('test-stay');
    await expect(getUnit('test-stay')).resolves.toMatchObject({ title: 'Test stay', guests: 4 });
  });

  it('gets a server quote, and the server rejects an unknown promo code', async () => {
    const quote = await getQuote('test-stay', { checkin, checkout, adults: 2, teens: 0 });
    expect(quote).toMatchObject({ available: true, nights: 3 });
    expect(quote.total_egp).toBeGreaterThan(0);
    await expect(validatePromo({ code: 'NO-SUCH-CODE', amount: quote.total_egp, unit_slug: 'test-stay' })).rejects.toMatchObject({ kind: expect.stringMatching(/validation|notFound/) });
  });

  it('sends a booking request; the server prices it and it appears in my bookings', async () => {
    await signUpGuest({ email: `book.${Date.now()}@example.test`, password: 'Guest-Test-Pass-1!', full_name: 'Booking Guest' });
    const quote = await getQuote('test-stay', { checkin, checkout, adults: 2, teens: 0 });
    const res = await createBooking({
      slug: 'test-stay', checkin, checkout, adults: 2, teens: 0, guest_name: 'Booking Guest', guest_email: (await myEmail())!,
      guest_phone: '+201000000000', notes: '', payment_method: 'instapay', idPhotos: [],
    });
    expect(res.mode).toBe('hold');
    const mine = await myBookings();
    const booked = mine.find((b) => res.mode === 'hold' && b.id === res.booking.id);
    expect(booked).toMatchObject({ status: 'pending', listing_slug: 'test-stay' });
    expect(Number(booked!.total_egp)).toBe(quote.total_egp);
  });

  it('a card session is visible only to the guest who started it', async () => {
    await signUpGuest({ email: `other.${Date.now()}@example.test`, password: 'Guest-Test-Pass-1!', full_name: 'Other Guest' });
    await expect(cardSessionStatus('TEST-CARD-1')).rejects.toMatchObject({ kind: 'notFound' });
    await signOut('manual');
    await signUpGuest({ email: 'card.guest@example.test', password: 'Guest-Test-Pass-1!', full_name: 'Card Guest' });
    await expect(cardSessionStatus('TEST-CARD-1')).resolves.toEqual({ status: 'pending', booking_id: null });
  });

  it("Paymob's return sends app sessions back to the app with only the order id", async () => {
    const app = await fetch(`${env.apiUrl}/api/payments/paymob-callback?merchant_order_id=TEST-CARD-1&success=true`, { redirect: 'manual' });
    expect(app.status).toBe(302);
    expect(app.headers.get('location')).toBe('soulhospitality://payment-result?order=TEST-CARD-1');
    const web = await fetch(`${env.apiUrl}/api/payments/paymob-callback?merchant_order_id=UNKNOWN&success=true`, { redirect: 'manual' });
    expect(web.headers.get('location')).toMatch(/\/checkout\/payment\/callback\?status=success$/);
  });
});

async function myEmail() {
  return (await guestMe()).user.email;
}
