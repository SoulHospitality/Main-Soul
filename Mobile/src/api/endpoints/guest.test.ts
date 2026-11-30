import MockAdapter from 'axios-mock-adapter';
import { api, resetAuthConfig, setRequestLogger } from '../client';
import {
  addToWishlist,
  cardSessionStatus,
  chatConfig,
  createBooking,
  getAvailability,
  getCatalog,
  getQuote,
  getUnit,
  listUnits,
  myBookings,
  removeFromWishlist,
  sendChatMessage,
  startChat,
  validatePromo,
  wishlist,
} from './guest';

let mock: MockAdapter;
beforeAll(() => setRequestLogger(null));
beforeEach(() => {
  mock = new MockAdapter(api);
  resetAuthConfig();
});
afterEach(() => mock.restore());

describe('guest endpoints', () => {
  it('pages the catalogue with limit and offset and passes filters through', async () => {
    mock.onGet('/units', { params: { limit: 20, offset: 40, project: 'GAIA', guests: 4 } }).reply(200, { items: [], total: 0 });
    await expect(listUnits({ limit: 20, offset: 40, project: 'GAIA', guests: 4 })).resolves.toEqual({ items: [], total: 0 });
  });

  it('reads a unit, its availability and a quote', async () => {
    mock.onGet('/units/gaia-1').reply(200, { slug: 'gaia-1', title: 'GAIA 1' });
    mock.onGet('/units/gaia-1/availability', { params: { from: '2027-01-01', to: '2027-04-01' } }).reply(200, { blocked: [{ date: '2027-01-03', source: 'reservation' }], checkout_dates: [] });
    mock.onGet('/units/gaia-1/quote', { params: { checkin: '2027-01-10', checkout: '2027-01-13', adults: 2, teens: 1 } }).reply(200, { available: true, total_egp: 31750 });
    await expect(getUnit('gaia-1')).resolves.toMatchObject({ title: 'GAIA 1' });
    await expect(getAvailability('gaia-1', '2027-01-01', '2027-04-01')).resolves.toMatchObject({ blocked: [{ date: '2027-01-03' }] });
    await expect(getQuote('gaia-1', { checkin: '2027-01-10', checkout: '2027-01-13', adults: 2, teens: 1 })).resolves.toMatchObject({ total_egp: 31750 });
  });

  it('asks the server to validate a promo code against the quoted total', async () => {
    mock.onPost('/promo-codes/validate', { code: 'SUMMER', amount: 31750, unit_slug: 'gaia-1', email: 'g@x.co' }).reply(200, { valid: true, code: 'SUMMER', discounted_total: 28575 });
    await expect(validatePromo({ code: 'SUMMER', amount: 31750, unit_slug: 'gaia-1', email: 'g@x.co' })).resolves.toMatchObject({ valid: true, discounted_total: 28575 });
  });

  it('sends the booking as multipart without any price; the server prices it', async () => {
    let sent: FormData | undefined;
    mock.onPost('/bookings/checkout').reply((config) => {
      sent = config.data as FormData;
      return [201, { mode: 'hold', booking: { id: 7 }, message: 'Request received' }];
    });
    await createBooking({
      slug: 'gaia-1',
      checkin: '2027-01-10',
      checkout: '2027-01-13',
      adults: 2,
      teens: 1,
      guest_name: 'Guest Name',
      guest_email: 'g@x.co',
      guest_phone: '+201000000000',
      notes: '',
      payment_method: 'instapay',
      promo_code: 'SUMMER',
      idPhotos: [{ uri: 'file:///id.jpg', name: 'id.jpg', type: 'image/jpeg' }],
    });
    expect(sent).toBeInstanceOf(FormData);
    const fields = Object.fromEntries([...(sent as FormData).entries()].filter(([k]) => k !== 'id_photos'));
    expect(fields).toMatchObject({ slug: 'gaia-1', checkin: '2027-01-10', adults: '2', teens: '1', children: '1', guests: '3', payment_method: 'instapay', promo_code: 'SUMMER', return_to: 'app' });
    expect(Object.keys(fields).some((k) => /total|price|amount/.test(k))).toBe(false);
  });

  it('reads my bookings and a card session status', async () => {
    mock.onGet('/bookings/mine').reply(200, { items: [{ id: 7 }] });
    mock.onGet('/bookings/card-sessions/SOUL-1').reply(200, { status: 'paid', booking_id: 7 });
    await expect(myBookings()).resolves.toEqual([{ id: 7 }]);
    await expect(cardSessionStatus('SOUL-1')).resolves.toEqual({ status: 'paid', booking_id: 7 });
  });

  it('syncs the wishlist with the server', async () => {
    mock.onGet('/wishlist').reply(200, { items: [{ listing_wp_id: 1000269 }] });
    mock.onPost('/wishlist', { listing_wp_id: 1000269, listing_slug: 'gaia-1' }).reply(200, { ok: true });
    mock.onDelete('/wishlist/1000269').reply(200, { ok: true });
    await expect(wishlist()).resolves.toEqual([{ listing_wp_id: 1000269 }]);
    await expect(addToWishlist(1000269, 'gaia-1')).resolves.toBeUndefined();
    await expect(removeFromWishlist(1000269)).resolves.toBeUndefined();
  });

  it('uses the website chat API', async () => {
    mock.onGet('/chat/config').reply(200, { enabled: false });
    mock.onPost('/chat/sessions').reply(201, { token: 'abc123abc123abc123abc123', status: 'bot', messages: [] });
    mock.onPost('/chat/sessions/abc123abc123abc123abc123/messages', { text: 'Hi' }).reply(202, { status: 'bot', messages: [{ id: 1, role: 'user', body: 'Hi' }] });
    await expect(chatConfig()).resolves.toEqual({ enabled: false });
    await expect(startChat()).resolves.toMatchObject({ token: 'abc123abc123abc123abc123' });
    await expect(sendChatMessage('abc123abc123abc123abc123', 'Hi')).resolves.toMatchObject({ messages: [{ body: 'Hi' }] });
  });

  it('reads destinations and their projects', async () => {
    mock.onGet('/projects/catalog').reply(200, { success: true, data: { destinations: ['Gouna'], projectsByDestination: { Gouna: ['G-Cribs'] }, items: [] } });
    await expect(getCatalog()).resolves.toMatchObject({ destinations: ['Gouna'] });
  });
});
