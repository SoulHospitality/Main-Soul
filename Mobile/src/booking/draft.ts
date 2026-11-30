import { create } from 'zustand';
import type { PromoResult } from '@/api/endpoints/guest';

/**
 * The stay a guest is putting together (dates, guests, a validated promo code) while moving from the stay screen to
 * checkout and through sign-in. UI state only: prices are never stored here, and the server re-checks everything.
 */
export interface BookingDraft {
  slug: string | null;
  title: string | null;
  checkin: string | null;
  checkout: string | null;
  adults: number;
  teens: number;
  promo: PromoResult | null;
  start: (slug: string, title: string) => void;
  setDates: (checkin: string | null, checkout: string | null) => void;
  setGuests: (adults: number, teens: number) => void;
  setPromo: (promo: PromoResult | null) => void;
  reset: () => void;
}

const EMPTY = { slug: null, title: null, checkin: null, checkout: null, adults: 2, teens: 0, promo: null };

export const useBookingDraft = create<BookingDraft>()((set, get) => ({
  ...EMPTY,
  start(slug, title) {
    if (get().slug !== slug) set({ ...EMPTY, slug, title });
  },
  // Any change to the stay voids a promo checked against the old total.
  setDates: (checkin, checkout) => set({ checkin, checkout, promo: null }),
  setGuests: (adults, teens) => set({ adults, teens, promo: null }),
  setPromo: (promo) => set({ promo }),
  reset: () => set(EMPTY),
}));
