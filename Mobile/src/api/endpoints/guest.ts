import { api } from '../client';

/**
 * Guest-facing endpoints (docs/mobile/API_AUDIT.md §B). Every price, availability answer and promo result comes
 * from the server; the app only displays it.
 */

export interface UnitSummary {
  id: string;
  slug: string;
  title: string;
  compound: string | null;
  project: string | null;
  area: string | null;
  beds: number | null;
  baths: number | null;
  guests: number | null;
  cover_url: string | null;
  photo_urls: string[] | null;
  wp_post_id: number;
  featured: boolean;
  property_type: string | null;
  price_currency: string | null;
  from_price: number | null;
  min_nights: number | null;
  average_rating: string | number | null;
  review_count: number | null;
  facilities?: string[] | null;
}

export interface UnitDetail extends UnitSummary {
  view: string | null;
  size_m2: number | null;
  the_property: string | null;
  short_description: string | null;
  guest_access: string | null;
  neighborhood: string | null;
  getting_around: string | null;
  amenities: string[] | null;
  lat: number | null;
  lng: number | null;
  location_link: string | null;
  disable_automatic_reservations: boolean;
  beach_policy: { enabled: boolean } | null;
  project_info?: { rules: string | null; rules_ar: string | null; location_url: string | null; address: string | null } | null;
}

export interface UnitListParams {
  q?: string;
  project?: string;
  destination?: string;
  guests?: number;
  /** Exact compound (the website's similar homes). */
  compound?: string;
  featured?: number;
  /** Website search filters: bedrooms (at least), property types (comma list), dates, server-side sort. */
  beds?: number;
  types?: string;
  checkin?: string;
  checkout?: string;
  sort?: 'reviews-desc' | 'reviews-asc' | 'newest';
  limit?: number;
  offset?: number;
}

export interface Catalog {
  destinations: string[];
  projectsByDestination: Record<string, string[]>;
  items: { id: string; destination: string; name: string; image_url: string | null }[];
}

export interface Availability {
  blocked: { date: string; source: string }[];
  checkout_dates: string[];
}

export interface Quote {
  available: boolean;
  reason?: string;
  nights: number;
  perNight: { date: string; price: number; currency: string }[];
  subtotal: number;
  offer: { title?: string; discount_egp?: number } | null;
  lines: { key: string; label: string; amount: number }[];
  total_egp: number;
  currency: string;
  security_deposit_egp?: number;
}

export interface PromoResult {
  valid: boolean;
  code: string;
  discount_percent?: number | null;
  discount_amount?: number | null;
  discount_amount_applied?: number;
  discounted_total: number;
}

export interface GuestBooking {
  id: number;
  listing_slug: string | null;
  listing_title: string | null;
  unit_title: string | null;
  unit_slug: string | null;
  checkin: string;
  checkout: string;
  guests: number | null;
  total_egp: string | number | null;
  currency: string | null;
  status: string;
  payment_status: string | null;
  payment_method: string | null;
  is_current_stay: boolean;
  created_at: string;
}

export type PaymentMethod = 'instapay' | 'cash' | 'paymob_card';

export interface BookingInput {
  slug: string;
  checkin: string;
  checkout: string;
  adults: number;
  teens: number;
  guest_name: string;
  guest_email: string;
  guest_phone: string;
  notes: string;
  payment_method: PaymentMethod;
  promo_code?: string;
  /** Spend Soul Points; the server works out the discount from the guest's balance. */
  use_points?: boolean;
  idPhotos: { uri: string; name: string; type: string }[];
}

export type BookingResult =
  | { mode: 'hold'; booking: { id: number } & Partial<GuestBooking>; message?: string }
  | { mode: 'paymob'; checkoutUrl: string; merchantOrderId: string };

export interface WishlistItem {
  listing_wp_id: number;
  listing_slug: string | null;
  slug: string | null;
  title: string | null;
  cover_url: string | null;
  compound: string | null;
  beds: number | null;
  guests: number | null;
}

export interface ChatView {
  token?: string;
  status: 'bot' | 'team';
  bot_typing?: boolean;
  messages: { id: number; role: 'user' | 'assistant' | 'agent' | string; body: string; created_at?: string }[];
}

export async function listUnits(params: UnitListParams = {}): Promise<{ items: UnitSummary[]; total: number }> {
  const { data } = await api.get('/units', { params });
  return data;
}

export async function getUnit(slug: string): Promise<UnitDetail> {
  const { data } = await api.get(`/units/${encodeURIComponent(slug)}`);
  return data;
}

export async function getAvailability(slug: string, from: string, to: string): Promise<Availability> {
  const { data } = await api.get(`/units/${encodeURIComponent(slug)}/availability`, { params: { from, to } });
  return data;
}

/** The guest's price for each night (EGP, with the website's guest markup), as the website calendar shows it. */
export async function getDailyPrices(slug: string, from: string, to: string): Promise<Record<string, number>> {
  const { data } = await api.get<{ prices?: Record<string, number | string> }>(`/units/${encodeURIComponent(slug)}/pricing`, { params: { from, to } });
  const out: Record<string, number> = {};
  for (const [day, value] of Object.entries(data?.prices ?? {})) {
    const n = Number(value);
    if (Number.isFinite(n) && n > 0) out[day.slice(0, 10)] = n;
  }
  return out;
}

export async function getQuote(slug: string, q: { checkin: string; checkout: string; adults: number; teens: number }): Promise<Quote> {
  const { data } = await api.get(`/units/${encodeURIComponent(slug)}/quote`, { params: q });
  return data;
}

export async function validatePromo(input: { code: string; amount: number; unit_slug: string; email?: string; phone?: string }): Promise<PromoResult> {
  const { data } = await api.post('/promo-codes/validate', input);
  return data;
}

export async function getCatalog(): Promise<Catalog> {
  const { data } = await api.get('/projects/catalog');
  return data.data;
}

/** A slideshow slide from the PMS "Website & app" controller (Server/src/routes/pms/siteSettingsAdmin.js). */
export interface SiteSlide {
  src: string;
  seconds: number;
  title_light_en?: string;
  title_light_ar?: string;
  title_em_en?: string;
  title_em_ar?: string;
  subtitle_en?: string;
  subtitle_ar?: string;
}

/** The website's Home sections, in order (Server/src/lib/siteSettings.js HOME_SECTIONS); the app's Home has the same. */
export const HOME_SECTIONS = ['compounds', 'marquee', 'featured', 'trust', 'interlude', 'host', 'manifesto', 'partners'] as const;
export type AppSection = (typeof HOME_SECTIONS)[number];

export interface SiteContent {
  hero: { mode: 'video' | 'slideshow'; slides: SiteSlide[] };
  /** Website section switches; a section hidden on the website is hidden in the app too. */
  sections: Record<AppSection, boolean>;
  interlude: { image: string; lead_en: string; lead_ar: string; em_en: string; em_ar: string };
  host: { image: string; title_en: string; title_ar: string };
  partners: { label: string; src: string }[];
  /** The app's own part: its slideshow source and app-only section switches. */
  app: { hero: { source: 'website' | 'custom'; slides: SiteSlide[] }; sections: Record<AppSection, boolean> };
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** Public site content: the website's hero and the app's own part (slideshow source, home sections). */
export async function getSiteContent(): Promise<SiteContent> {
  const { data } = await api.get('/site-content');
  const app = data?.app ?? {};
  const flags = (src: Record<string, unknown> | undefined) => Object.fromEntries(HOME_SECTIONS.map((k) => [k, src?.[k] !== false])) as Record<AppSection, boolean>;
  return {
    hero: { mode: data?.hero?.mode === 'slideshow' ? 'slideshow' : 'video', slides: Array.isArray(data?.hero?.slides) ? data.hero.slides : [] },
    sections: flags(data?.sections),
    interlude: { image: str(data?.interlude?.image), lead_en: str(data?.interlude?.lead_en), lead_ar: str(data?.interlude?.lead_ar), em_en: str(data?.interlude?.em_en), em_ar: str(data?.interlude?.em_ar) },
    host: { image: str(data?.host?.image), title_en: str(data?.host?.title_en), title_ar: str(data?.host?.title_ar) },
    partners: Array.isArray(data?.partners) ? data.partners.filter((x: { src?: unknown }) => typeof x?.src === 'string').map((x: { label?: unknown; src: string }) => ({ label: str(x.label), src: x.src })) : [],
    app: {
      hero: { source: app.hero?.source === 'custom' ? 'custom' : 'website', slides: Array.isArray(app.hero?.slides) ? app.hero.slides : [] },
      sections: flags(app.sections),
    },
  };
}

/** The slides the app shows: its own when set, else the website's, else none (the screen uses the brand photo). */
/** A Home section shows when it's on for the website and not switched off for the app. */
export function sectionOn(c: SiteContent | undefined, key: AppSection): boolean {
  return !c || (c.sections[key] && c.app.sections[key]);
}

export function appSlides(c: SiteContent | undefined): SiteSlide[] {
  if (!c) return [];
  const own = c.app.hero.slides.filter((s) => s.src);
  if (c.app.hero.source === 'custom' && own.length) return own;
  return c.hero.slides.filter((s) => s.src);
}

export async function listOffers(): Promise<{ id: string | number; title?: string; title_en?: string; description?: string; image_url?: string }[]> {
  const { data } = await api.get('/offers');
  return data.items ?? [];
}

/**
 * Multipart booking request, the same fields the website sends. No price is sent: the server quotes the stay
 * again, re-checks availability and the promo code, and decides the total.
 */
export async function createBooking(input: BookingInput): Promise<BookingResult> {
  const form = new FormData();
  const fields: Record<string, string> = {
    slug: input.slug,
    checkin: input.checkin,
    checkout: input.checkout,
    adults: String(input.adults),
    teens: String(input.teens),
    children: String(input.teens),
    nanny_count: '0',
    guests: String(input.adults + input.teens),
    guest_name: input.guest_name,
    guest_email: input.guest_email,
    guest_phone: input.guest_phone,
    notes: input.notes,
    payment_method: input.payment_method,
    return_to: 'app',
  };
  if (input.promo_code) fields.promo_code = input.promo_code;
  if (input.use_points) fields.use_points = '1';
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  for (const photo of input.idPhotos) form.append('id_photos', photo as unknown as Blob);
  const { data } = await api.post('/bookings/checkout', form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 60_000 });
  return data;
}

export async function myBookings(): Promise<GuestBooking[]> {
  const { data } = await api.get('/bookings/mine');
  return data.items ?? [];
}

export async function cardSessionStatus(merchantOrderId: string): Promise<{ status: 'pending' | 'paid' | 'failed'; booking_id: number | null }> {
  const { data } = await api.get(`/bookings/card-sessions/${encodeURIComponent(merchantOrderId)}`);
  return data;
}

export interface GuestNotification {
  id: number;
  type: string;
  title: string;
  body: string;
  booking_id: string | null;
  read_at: string | null;
  created_at: string;
}

/** The signed-in guest's notifications (newest first) and how many are unread. */
export async function guestNotifications(): Promise<{ items: GuestNotification[]; unread: number }> {
  const { data } = await api.get('/guest/notifications');
  const items: GuestNotification[] = Array.isArray(data?.items) ? data.items : [];
  return { items, unread: Number(data?.unread) || items.filter((n) => !n.read_at).length };
}

export interface PointsEntry {
  id: number;
  points: number;
  reason: string;
  created_at: string;
  listing_title: string | null;
}

export interface PointsSummary {
  balance: number;
  rate: { points: number; egp: number } | null;
  value_egp: number;
  history: PointsEntry[];
}

/** The signed-in guest's Soul Points: balance, what it is worth in EGP, and the history. */
export async function guestPoints(): Promise<PointsSummary> {
  const { data } = await api.get('/guest/notifications/points');
  return {
    balance: Number(data?.balance) || 0,
    rate: data?.rate ?? null,
    value_egp: Number(data?.value_egp) || 0,
    history: Array.isArray(data?.history) ? data.history : [],
  };
}

/**
 * Asks the server whether a photo shows an ID or passport. False only when the check clearly says it doesn't;
 * any error resolves true (the server checks again when the booking is sent).
 */
export async function checkIdPhoto(photo: { uri: string; name: string; type: string }): Promise<boolean> {
  try {
    const form = new FormData();
    form.append('photo', photo as unknown as Blob);
    const { data } = await api.post('/id-check', form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 30_000 });
    return data?.ok !== false;
  } catch {
    return true;
  }
}

export async function markGuestNotificationsRead(): Promise<void> {
  await api.post('/guest/notifications/read-all');
}

export async function wishlist(): Promise<WishlistItem[]> {
  const { data } = await api.get('/wishlist');
  return data.items ?? [];
}

export async function addToWishlist(listingWpId: number, slug: string): Promise<void> {
  await api.post('/wishlist', { listing_wp_id: listingWpId, listing_slug: slug });
}

export async function removeFromWishlist(listingWpId: number): Promise<void> {
  await api.delete(`/wishlist/${listingWpId}`);
}

export async function chatConfig(): Promise<{ enabled: boolean }> {
  const { data } = await api.get('/chat/config');
  return data;
}

export async function startChat(): Promise<ChatView & { token: string }> {
  const { data } = await api.post('/chat/sessions');
  return data;
}

export async function getChat(token: string): Promise<ChatView> {
  const { data } = await api.get(`/chat/sessions/${token}`);
  return data;
}

export async function sendChatMessage(token: string, text: string): Promise<ChatView> {
  const { data } = await api.post(`/chat/sessions/${token}/messages`, { text });
  return data;
}

export interface UnitReview {
  id: number | string;
  guestName: string | null;
  rating: number;
  comment: string | null;
  createdAt: string | null;
}

/** Published reviews of a home (the website's reviews section). */
export async function getUnitReviews(slug: string): Promise<{ items: UnitReview[]; average_rating: number; review_count: number }> {
  const { data } = await api.get(`/units/${encodeURIComponent(slug)}/reviews`);
  return { items: Array.isArray(data?.items) ? data.items : [], average_rating: Number(data?.average_rating || 0), review_count: Number(data?.review_count || 0) };
}
