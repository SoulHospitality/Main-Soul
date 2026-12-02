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
  featured?: number;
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

export type AppSection = 'destinations' | 'featured' | 'how' | 'offers' | 'help';

export interface SiteContent {
  hero: { mode: 'video' | 'slideshow'; slides: SiteSlide[] };
  app: { hero: { source: 'website' | 'custom'; slides: SiteSlide[] }; sections: Record<AppSection, boolean> };
}

/** Public site content: the website's hero and the app's own part (slideshow source, home sections). */
export async function getSiteContent(): Promise<SiteContent> {
  const { data } = await api.get('/site-content');
  const app = data?.app ?? {};
  return {
    hero: { mode: data?.hero?.mode === 'slideshow' ? 'slideshow' : 'video', slides: Array.isArray(data?.hero?.slides) ? data.hero.slides : [] },
    app: {
      hero: { source: app.hero?.source === 'custom' ? 'custom' : 'website', slides: Array.isArray(app.hero?.slides) ? app.hero.slides : [] },
      sections: {
        destinations: app.sections?.destinations !== false,
        featured: app.sections?.featured !== false,
        how: app.sections?.how !== false,
        offers: app.sections?.offers !== false,
        help: app.sections?.help !== false,
      },
    },
  };
}

/** The slides the app shows: its own when set, else the website's, else none (the screen uses the brand photo). */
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
