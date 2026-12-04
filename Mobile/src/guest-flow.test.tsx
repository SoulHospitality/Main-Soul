import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import MockAdapter from 'axios-mock-adapter';
import { renderRouter } from 'expo-router/testing-library';
import { useStaySearch } from './components/site/search';
import { api, setRequestLogger } from '@/api/client';
import { queryClient } from '@/api/query-client';
import { useSession } from '@/auth/session-store';
import { useBookingDraft } from '@/booking/draft';
import { addDays, todayInCairo } from '@/booking/stay';
import { APP } from '@/test-utils/routes';

const mockStore = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'x',
  getItemAsync: jest.fn(async (k: string) => mockStore.get(k) ?? null),
  setItemAsync: jest.fn(async (k: string, v: string) => void mockStore.set(k, v)),
  deleteItemAsync: jest.fn(async (k: string) => void mockStore.delete(k)),
}));
jest.mock('socket.io-client', () => ({ io: () => ({ on() { return this; }, off() { return this; }, connect() { return this; }, disconnect() { return this; }, removeAllListeners() { return this; } }) }));
jest.mock('expo-haptics', () => ({
  selectionAsync: jest.fn(async () => {}),
  impactAsync: jest.fn(async () => {}),
  notificationAsync: jest.fn(async () => {}),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium' },
  NotificationFeedbackType: { Success: 'success', Error: 'error' },
}));
jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: 'file:///id.jpg', fileName: 'id.jpg', mimeType: 'image/jpeg' }] })),
}));

const UNIT = {
  id: 'u1', slug: 'gaia-1', title: '2BR | Sea view | GAIA', compound: 'GAIA', project: 'GAIA', area: 'North Coast', beds: 2, baths: 2, guests: 4,
  cover_url: null, photo_urls: [], wp_post_id: 501, featured: false, property_type: 'Chalet', price_currency: 'EGP', from_price: 8000, min_nights: 2,
  average_rating: '0', review_count: 0, facilities: ['Private beach'],
};
const DETAIL = { ...UNIT, view: 'Sea view', size_m2: 120, the_property: 'A bright chalet by the sea.', amenities: ['Wi-Fi', 'Washer'], lat: null, lng: null, location_link: null, disable_automatic_reservations: false, beach_policy: { enabled: true }, project_info: { rules: 'No parties.', rules_ar: null, location_url: 'https://maps.example.test', address: null } };
const QUOTE = { available: true, nights: 3, perNight: [], subtotal: 24000, offer: null, lines: [{ key: 'cleaning', label: 'Housekeeping fee', amount: 1500 }], total_egp: 25500, currency: 'EGP' };
const guestSession = { user: { id: 'g1', email: 'g@x.co', user_metadata: { full_name: 'Guest Person' } }, accessToken: 'ga', refreshToken: 'gr' };

let http: MockAdapter;
beforeAll(() => setRequestLogger(null));
beforeEach(() => {
  mockStore.clear();
  queryClient.clear();
  useSession.setState(useSession.getInitialState());
  useBookingDraft.getState().reset();
  useStaySearch.getState().clear();
  http = new MockAdapter(api);
  http.onGet('/projects/catalog').reply(200, { success: true, data: { destinations: ['North Coast'], projectsByDestination: { 'North Coast': ['GAIA'] }, items: [] } });
  http.onGet('/chat/config').reply(200, { enabled: false });
});
afterEach(() => http.restore());

function signedInGuest() {
  mockStore.set('soul.mode', 'guest');
  mockStore.set('soul.guest.access', 'ga');
  mockStore.set('soul.guest.refresh', 'gr');
  mockStore.set('soul.guest.user', JSON.stringify(guestSession.user));
  http.onGet('/auth/me').reply(200, { user: guestSession.user, profile: { id: 'g1', email: 'g@x.co', full_name: 'Guest Person', phone: '+201000000000' } });
  http.onGet('/wishlist').reply(200, { items: [] });
}

/** Dates next month so they are always in the future. */
function nextMonthDays() {
  const today = todayInCairo();
  const [y, m] = today.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m, 1));
  const month = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  const label = (day: number) => new RegExp(`^${day} ${new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d)}`);
  return { month, label, iso: (day: number) => `${month}-${String(day).padStart(2, '0')}` };
}

describe('guest browsing (no account)', () => {
  it('lists stays from the server and opens one', async () => {
    http.onGet('/units').reply(200, { items: [UNIT], total: 1 });
    http.onGet('/units/gaia-1').reply(200, DETAIL);
    await renderRouter(APP, { initialUrl: '/guest/explore' });
    await fireEvent.press(await screen.findByRole('button', { name: '2BR | Sea view | GAIA, GAIA · North Coast' }));
    await waitFor(() => expect(screen).toHavePathname('/guest/unit/gaia-1'));
    expect(await screen.findByText('A bright chalet by the sea.')).toBeOnTheScreen();
    expect(screen.getByText('Wi-Fi')).toBeOnTheScreen();
    expect(screen.getByText('No parties.')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Reserve' })).toBeOnTheScreen();
    expect(screen.getByRole('link', { name: 'WhatsApp Inquiry' })).toBeOnTheScreen();
  });

  it('shows the empty state and lets the guest clear filters', async () => {
    http.onGet('/units').reply(200, { items: [], total: 0 });
    await renderRouter(APP, { initialUrl: '/guest/explore' });
    await fireEvent.press(await screen.findByRole('search'));
    await fireEvent.press(await screen.findByRole('button', { name: 'North Coast' }));
    await fireEvent.press(screen.getAllByRole('button', { name: 'Search Properties' }).at(-1)!);
    expect(await screen.findByText('No homes match')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Reset filters' })).toBeOnTheScreen();
  });

  it('shows an error with retry when the catalogue fails', async () => {
    http.onGet('/units').networkError();
    await renderRouter(APP, { initialUrl: '/guest/explore' });
    expect(await screen.findByText("Couldn't load stays", {}, { timeout: 8000 })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeOnTheScreen();
  });
});

describe('quote and promo code', () => {
  async function openBooking() {
    const d = nextMonthDays();
    http.onGet('/units/gaia-1').reply(200, DETAIL);
    http.onGet('/units/gaia-1/availability').reply(200, { blocked: [{ date: d.iso(20), source: 'reservation' }], checkout_dates: [] });
    useBookingDraft.getState().start('gaia-1', UNIT.title);
    await renderRouter(APP, { initialUrl: '/guest/book/gaia-1' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Next month' }));
    return d;
  }

  it('asks the server for the price and shows its breakdown', async () => {
    const d = await openBooking();
    http.onGet('/units/gaia-1/quote', { params: { checkin: d.iso(10), checkout: d.iso(13), adults: 2, teens: 0 } }).reply(200, QUOTE);
    await fireEvent.press(screen.getByRole('button', { name: d.label(10) }));
    await fireEvent.press(screen.getByRole('button', { name: d.label(13) }));
    expect(await screen.findByText('Housekeeping fee')).toBeOnTheScreen();
    expect(screen.getByText('EGP 25,500')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Continue to booking' })).toBeEnabled();
  });

  it('the calendar shows each free night’s price from the server, not on taken nights', async () => {
    const d = nextMonthDays();
    http.onGet('/units/gaia-1/pricing').reply(200, { prices: { [d.iso(10)]: 8000, [d.iso(11)]: '8500.00', [d.iso(20)]: 9000 } });
    await openBooking();
    expect(await screen.findByText('8k')).toBeOnTheScreen();
    expect(screen.getByText('8.5k')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: new RegExp(`^10 .*EGP 8,000`) })).toBeOnTheScreen();
    expect(screen.queryByText('9k')).toBeNull(); // the 20th is taken
    expect(http.history.get.find((r) => r.url === '/units/gaia-1/pricing')?.params).toMatchObject({ from: expect.any(String), to: expect.any(String) });
  });

  it('refuses a range with a taken night before asking for a price', async () => {
    const d = await openBooking();
    await fireEvent.press(screen.getByRole('button', { name: d.label(18) }));
    await fireEvent.press(screen.getByRole('button', { name: d.label(22) }));
    expect(screen.getByText('Some nights in this range are taken. Choose other dates.')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Continue to booking' })).toBeDisabled();
  });

  it('shows the server message for an invalid code and the server total for a valid one', async () => {
    const d = await openBooking();
    http.onGet('/units/gaia-1/quote').reply(200, QUOTE);
    await fireEvent.press(screen.getByRole('button', { name: d.label(10) }));
    await fireEvent.press(screen.getByRole('button', { name: d.label(13) }));
    await screen.findByText('Housekeeping fee');
    http.onPost('/promo-codes/validate', { code: 'NOPE', amount: 25500, unit_slug: 'gaia-1' }).reply(400, { valid: false, error: 'Promo code not found' });
    await fireEvent.changeText(screen.getByLabelText('Promo code'), 'NOPE');
    await fireEvent.press(screen.getByRole('button', { name: 'Apply' }));
    expect(await screen.findByText('Promo code not found')).toBeOnTheScreen();
    http.onPost('/promo-codes/validate').reply(200, { valid: true, code: 'SUMMER', discount_amount_applied: 2550, discounted_total: 22950 });
    await fireEvent.changeText(screen.getByLabelText('Promo code'), 'SUMMER');
    await fireEvent.press(screen.getByRole('button', { name: 'Apply' }));
    expect(await screen.findByText('Total after code')).toBeOnTheScreen();
    expect(screen.getByText('EGP 22,950')).toBeOnTheScreen();
  });

  it('checkout asks a signed-out guest to sign in', async () => {
    const d = nextMonthDays();
    useBookingDraft.setState({ slug: 'gaia-1', title: UNIT.title, checkin: d.iso(10), checkout: d.iso(13) });
    http.onGet('/units/gaia-1/quote').reply(200, QUOTE);
    await renderRouter(APP, { initialUrl: '/guest/checkout' });
    expect(await screen.findByText('Sign in to book. Your dates are kept.')).toBeOnTheScreen();
  });
});

describe('checkout (signed in)', () => {
  async function openCheckout() {
    signedInGuest();
    const d = nextMonthDays();
    useBookingDraft.setState({ slug: 'gaia-1', title: UNIT.title, checkin: d.iso(10), checkout: d.iso(13), adults: 2, teens: 0 });
    http.onGet('/units/gaia-1/quote').reply(200, QUOTE);
    await renderRouter(APP, { initialUrl: '/guest/checkout' });
    expect(await screen.findByDisplayValue('Guest Person')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Add photo' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'InstaPay' }));
  }

  it('sends one booking request even when Send is tapped twice, then shows the reference', async () => {
    let posts = 0;
    http.onPost('/bookings/checkout').reply(async () => {
      posts += 1;
      await new Promise((r) => setTimeout(r, 30));
      return [201, { mode: 'hold', booking: { id: 77 }, message: 'Request received' }];
    });
    await openCheckout();
    const send = screen.getByRole('button', { name: 'Send booking request' });
    await act(async () => {
      fireEvent.press(send);
      fireEvent.press(send);
    });
    expect(await screen.findByText('Reference: #77')).toBeOnTheScreen();
    expect(screen.getAllByText('Your reservation is on hold').length).toBeGreaterThan(0);
    expect(screen.getByText("Someone will contact you within 6 hours. Please don't try to book again.")).toBeOnTheScreen();
    expect(posts).toBe(1);
  });

  it('keeps the form and shows the reason when the dates were just taken', async () => {
    http.onPost('/bookings/checkout').reply(409, { error: 'Dates no longer available' });
    await openCheckout();
    await fireEvent.press(screen.getByRole('button', { name: 'Send booking request' }));
    expect(await screen.findByText('Dates no longer available')).toBeOnTheScreen();
    expect(screen.getByDisplayValue('Guest Person')).toBeOnTheScreen();
  });

  it('does not send without an ID photo', async () => {
    signedInGuest();
    const d = nextMonthDays();
    useBookingDraft.setState({ slug: 'gaia-1', title: UNIT.title, checkin: d.iso(10), checkout: d.iso(13) });
    http.onGet('/units/gaia-1/quote').reply(200, QUOTE);
    const post = jest.fn(() => [201, {}] as [number, object]);
    http.onPost('/bookings/checkout').reply(post);
    await renderRouter(APP, { initialUrl: '/guest/checkout' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Send booking request' }));
    expect(await screen.findByText('Add a photo of an ID or passport')).toBeOnTheScreen();
    expect(post).not.toHaveBeenCalled();
  });
});

describe('my bookings, wishlist, profile, support', () => {
  it('splits bookings into upcoming and past and opens one', async () => {
    signedInGuest();
    const today = todayInCairo();
    http.onGet('/bookings/mine').reply(200, {
      items: [
        { id: 1, unit_title: 'Upcoming stay', checkin: addDays(today, 10), checkout: addDays(today, 13), status: 'pending', payment_status: 'pending', total_egp: 9000, currency: 'EGP', is_current_stay: false },
        { id: 2, unit_title: 'Old stay', checkin: addDays(today, -40), checkout: addDays(today, -37), status: 'confirmed', payment_status: 'paid', total_egp: 7000, currency: 'EGP', is_current_stay: false },
      ],
    });
    await renderRouter(APP, { initialUrl: '/guest/bookings' });
    expect(await screen.findByText('Upcoming stay')).toBeOnTheScreen();
    expect(screen.queryByText('Old stay')).toBeNull();
    await fireEvent.press(screen.getByRole('tab', { name: /^Past/ }));
    expect(await screen.findByText('Old stay')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: /Old stay/ }));
    expect(await screen.findByText('#2')).toBeOnTheScreen();
    expect(screen.getByText('To change or cancel this booking, contact our team.')).toBeOnTheScreen();
  });

  it('saves a stay to the server wishlist from its page', async () => {
    signedInGuest();
    http.onGet('/units/gaia-1').reply(200, DETAIL);
    const added = jest.fn(() => [200, { ok: true }] as [number, object]);
    http.onPost('/wishlist', { listing_wp_id: 501, listing_slug: 'gaia-1' }).reply(added);
    await renderRouter(APP, { initialUrl: '/guest/unit/gaia-1' });
    await fireEvent.press(await screen.findByRole('button', { name: /^Save: / }));
    await waitFor(() => expect(added).toHaveBeenCalledTimes(1));
  });

  it('signed-out guests are sent to sign in when saving', async () => {
    http.onGet('/units/gaia-1').reply(200, DETAIL);
    await renderRouter(APP, { initialUrl: '/guest/unit/gaia-1' });
    await fireEvent.press(await screen.findByRole('button', { name: /^Save: / }));
    await waitFor(() => expect(screen).toHavePathname('/sign-in'));
  });

  it('profile shows the account from the server and the language choice', async () => {
    signedInGuest();
    await renderRouter(APP, { initialUrl: '/guest/profile' });
    expect(await screen.findByText('+201000000000')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'العربية' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeOnTheScreen();
  });

  it('support shows contact options when chat is switched off', async () => {
    await renderRouter(APP, { initialUrl: '/guest/support' });
    expect(await screen.findByText('Chat is closed right now.')).toBeOnTheScreen();
    expect(screen.getByRole('link', { name: /WhatsApp/ })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Start a chat' })).toBeNull();
  });

  it('chat starts a session and sends a message', async () => {
    const token = 'a'.repeat(32);
    http.onPost('/chat/sessions').reply(201, { token, status: 'bot', messages: [] });
    let history = [{ id: 1, role: 'assistant', body: 'Hello, how can we help?' }];
    http.onGet(`/chat/sessions/${token}`).reply(() => [200, { status: 'bot', messages: history }]);
    http.onPost(`/chat/sessions/${token}/messages`, { text: 'Is GAIA free in July?' }).reply(() => {
      history = [...history, { id: 2, role: 'user', body: 'Is GAIA free in July?' }];
      return [202, { status: 'bot', messages: history }];
    });
    await renderRouter(APP, { initialUrl: '/guest/chat' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Start a chat' }));
    expect(await screen.findByText('Hello, how can we help?')).toBeOnTheScreen();
    expect(mockStore.get('soul.chat.token')).toBe(token);
    await fireEvent.changeText(screen.getByLabelText('Write a message'), 'Is GAIA free in July?');
    await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Is GAIA free in July?')).toBeOnTheScreen();
  });
});

describe('payment return (status from the server only)', () => {
  it('shows a confirmed booking only when the server says paid', async () => {
    signedInGuest();
    http.onGet('/bookings/card-sessions/SOUL-1').reply(200, { status: 'paid', booking_id: 9 });
    await renderRouter(APP, { initialUrl: '/payment-result?order=SOUL-1' });
    expect(await screen.findByText('Your reservation is booked')).toBeOnTheScreen();
  });

  it('shows a failed payment when the server says failed', async () => {
    signedInGuest();
    http.onGet('/bookings/card-sessions/SOUL-2').reply(200, { status: 'failed', booking_id: null });
    await renderRouter(APP, { initialUrl: '/payment-result?order=SOUL-2&status=success' });
    expect(await screen.findByText("The payment didn't go through")).toBeOnTheScreen();
  });
});

describe('guest experience', () => {
  it('home shows the website homepage and its search opens the properties list', async () => {
    signedInGuest();
    http.onGet('/units').reply(200, { items: [UNIT], total: 1 });
    await renderRouter(APP, { initialUrl: '/guest' });
    // The website's homepage: its headline, sections and search panel.
    expect(await screen.findByText(/More than a stay/i)).toBeOnTheScreen();
    expect(screen.getByText(/Find your/i)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Search Properties' }));
    await waitFor(() => expect(screen).toHavePathname('/guest/explore'));
  });

  it('a stay can be shared with its website link', async () => {
    const { Share } = jest.requireActual<typeof import('react-native')>('react-native');
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' } as never);
    http.onGet('/units/gaia-1').reply(200, DETAIL);
    await renderRouter(APP, { initialUrl: '/guest/unit/gaia-1' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Share' }));
    expect(share).toHaveBeenCalledWith({ message: expect.stringContaining('/listings/gaia-1') });
    share.mockRestore();
  });

  it('saving a stay gives one light haptic', async () => {
    const Haptics = jest.requireMock<{ impactAsync: jest.Mock; selectionAsync: jest.Mock }>('expo-haptics');
    Haptics.impactAsync.mockClear();
    signedInGuest();
    http.onGet('/units/gaia-1').reply(200, DETAIL);
    http.onPost('/wishlist').reply(200, { ok: true });
    await renderRouter(APP, { initialUrl: '/guest/unit/gaia-1' });
    await fireEvent.press(await screen.findByRole('button', { name: /^Save: / }));
    expect(Haptics.impactAsync).toHaveBeenCalledTimes(1);
  });

  it('booking shows where the guest is: step 1 of 3', async () => {
    http.onGet('/units/gaia-1').reply(200, DETAIL);
    http.onGet('/units/gaia-1/availability').reply(200, { blocked: [], checkout_dates: [] });
    useBookingDraft.getState().start('gaia-1', DETAIL.title);
    await renderRouter(APP, { initialUrl: '/guest/book/gaia-1' });
    expect(await screen.findByRole('progressbar', { name: '1 / 3: Dates' })).toBeOnTheScreen();
  });
});

describe('guest notifications', () => {
  it('lists the guest’s notifications, marks them read, and opens the booking', async () => {
    signedInGuest();
    let readAll = 0;
    const items = [
      { id: 2, type: 'booking_confirmed', title: 'Your reservation is confirmed', body: 'GAIA 3BR, 20 Dec – 22 Dec.', booking_id: 'bk-1', read_at: null, created_at: '2026-12-04T10:00:00Z' },
      { id: 1, type: 'booking_on_hold', title: 'Your reservation is on hold', body: 'Someone will contact you within 6 hours.', booking_id: 'bk-1', read_at: '2026-12-04T09:00:00Z', created_at: '2026-12-04T08:00:00Z' },
    ];
    http.onGet('/guest/notifications').reply(() => [200, { items, unread: readAll ? 0 : 1 }]);
    http.onPost('/guest/notifications/read-all').reply(() => { readAll += 1; return [200, { ok: true }]; });
    http.onGet('/bookings/mine').reply(200, { items: [] });
    await renderRouter(APP, { initialUrl: '/guest/profile' });
    expect(await screen.findByRole('button', { name: 'Notifications, 1' })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Notifications, 1' }));
    expect(await screen.findByText('Your reservation is confirmed')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: /^Unread. Your reservation is confirmed/ })).toBeOnTheScreen();
    await waitFor(() => expect(readAll).toBe(1));
    await fireEvent.press(screen.getByRole('button', { name: /Your reservation is confirmed/ }));
    await waitFor(() => expect(screen).toHavePathname('/guest/booking/bk-1'));
  });

  it('asks a signed-out guest to sign in', async () => {
    await renderRouter(APP, { initialUrl: '/guest/notifications' });
    expect(await screen.findByText('Sign in to see your notifications.')).toBeOnTheScreen();
  });
});
