import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/auth/session-store';
import {
  addToWishlist,
  chatConfig,
  getDailyPrices, getAvailability,
  getCatalog,
  getQuote,
  getUnit,
  listOffers,
  getSiteContent,
  getUnitReviews,
  guestNotifications,
  guestPoints,
  markGuestNotificationsRead,
  listUnits,
  myBookings,
  removeFromWishlist,
  wishlist,
  type UnitListParams,
} from './endpoints/guest';

export const PAGE_SIZE = 20;

export const guestKeys = {
  units: (f: Omit<UnitListParams, 'limit' | 'offset'>) => ['units', f] as const,
  featured: ['units', 'featured'] as const,
  catalog: ['catalog'] as const,
  offers: ['offers'] as const,
  unit: (slug: string) => ['unit', slug] as const,
  availability: (slug: string, from: string, to: string) => ['availability', slug, from, to] as const,
  dailyPrices: (slug: string, from: string, to: string) => ['daily-prices', slug, from, to] as const,
  quote: (slug: string, q: object) => ['quote', slug, q] as const,
  bookings: ['bookings', 'mine'] as const,
  wishlist: ['wishlist'] as const,
  chatConfig: ['chat', 'config'] as const,
};

/** Slideshow and home sections from the PMS controller; refreshed every few minutes, cached between visits. */
export function useSiteContent() {
  return useQuery({ queryKey: ['site-content'], queryFn: getSiteContent, staleTime: 5 * 60_000 });
}

export function useUnits(filters: Omit<UnitListParams, 'limit' | 'offset'>) {
  return useInfiniteQuery({
    queryKey: guestKeys.units(filters),
    queryFn: ({ pageParam }) => listUnits({ ...filters, limit: PAGE_SIZE, offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, p) => n + p.items.length, 0);
      return loaded < last.total && last.items.length ? loaded : undefined;
    },
  });
}

/** Featured stays; when none are marked featured, the first page of the catalogue. */
export function useFeatured() {
  return useQuery({
    queryKey: guestKeys.featured,
    queryFn: async () => {
      const featured = await listUnits({ featured: 1, limit: 10 });
      if (featured.items.length) return { items: featured.items, featured: true };
      const any = await listUnits({ limit: 10 });
      return { items: any.items, featured: false };
    },
  });
}

export const useCatalog = () => useQuery({ queryKey: guestKeys.catalog, queryFn: getCatalog, staleTime: 10 * 60_000 });
export const useOffers = () => useQuery({ queryKey: guestKeys.offers, queryFn: listOffers });
export const useUnit = (slug: string) => useQuery({ queryKey: guestKeys.unit(slug), queryFn: () => getUnit(slug), enabled: !!slug });

/** Nightly prices for the calendar only; the stay's total always comes from the server quote. */
export function useDailyPrices(slug: string, from: string, to: string) {
  return useQuery({ queryKey: guestKeys.dailyPrices(slug, from, to), queryFn: () => getDailyPrices(slug, from, to), enabled: !!slug, staleTime: 5 * 60_000 });
}

export function useAvailability(slug: string, from: string, to: string) {
  return useQuery({ queryKey: guestKeys.availability(slug, from, to), queryFn: () => getAvailability(slug, from, to), enabled: !!slug, staleTime: 15_000 });
}

/** The server's price for a stay; refetched rather than trusted for long, since prices and availability change. */
export function useQuote(slug: string, q: { checkin: string; checkout: string; adults: number; teens: number } | null) {
  return useQuery({
    queryKey: guestKeys.quote(slug, q ?? {}),
    queryFn: () => getQuote(slug, q!),
    enabled: !!slug && !!q,
    staleTime: 60_000,
  });
}

export function useMyBookings() {
  const signedIn = useSession((s) => s.status === 'guest');
  return useQuery({ queryKey: guestKeys.bookings, queryFn: myBookings, enabled: signedIn });
}

/** The guest's notifications; refreshed every minute while the app is open. */
export function useGuestNotifications() {
  const signedIn = useSession((s) => s.status === 'guest');
  return useQuery({ queryKey: ['guest-notifications'], queryFn: guestNotifications, enabled: signedIn, refetchInterval: 60_000 });
}

export function useGuestPoints() {
  const signedIn = useSession((s) => s.status === 'guest');
  return useQuery({ queryKey: ['guest-points'], queryFn: guestPoints, enabled: signedIn });
}

export function useMarkGuestNotificationsRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: markGuestNotificationsRead,
    onSettled: () => qc.invalidateQueries({ queryKey: ['guest-notifications'] }),
  });
}

export function useWishlist() {
  const signedIn = useSession((s) => s.status === 'guest');
  return useQuery({ queryKey: guestKeys.wishlist, queryFn: wishlist, enabled: signedIn });
}

/** Saves or removes a stay on the server, then re-reads the list from the server (no local-only state). */
export function useToggleWishlist() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ wpPostId, slug, saved }: { wpPostId: number; slug: string; saved: boolean }) =>
      saved ? removeFromWishlist(wpPostId) : addToWishlist(wpPostId, slug),
    onSettled: () => qc.invalidateQueries({ queryKey: guestKeys.wishlist }),
  });
}

export const useChatConfig = () => useQuery({ queryKey: guestKeys.chatConfig, queryFn: chatConfig, staleTime: 5 * 60_000 });

export const useUnitReviews = (slug: string) => useQuery({ queryKey: ['unit-reviews', slug], queryFn: () => getUnitReviews(slug), enabled: !!slug, staleTime: 5 * 60_000 });

/** Other homes in the same compound (the website's "similar homes"), without this one. */
export function useSimilarUnits(slug: string, compound: string | null | undefined) {
  return useQuery({
    queryKey: ['similar', compound, slug],
    queryFn: async () => (await listUnits({ compound: compound ?? undefined, limit: 6 })).items.filter((u) => u.slug !== slug).slice(0, 3),
    enabled: !!compound,
    staleTime: 5 * 60_000,
  });
}
