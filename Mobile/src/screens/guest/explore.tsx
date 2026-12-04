import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { UnitListParams, UnitSummary } from '@/api/endpoints/guest';
import { useUnits } from '@/api/guest-queries';
import { Chip } from '@/components/guest';
import { Display, Eyebrow, GButton } from '@/components/site/editorial';
import { displayPrice, ListingCard, ListingCardSkeleton } from '@/components/site/listing-card';
import { SearchPill, SearchSheet, useStaySearch } from '@/components/site/search';
import { SiteHeader } from '@/components/site/site-header';
import { AppText, ErrorState, Icon, Modal, TextInput } from '@/components/ui';
import { useT } from '@/i18n';
import { useSiteT } from '@/i18n/site';
import { colors, fonts, radii, screenPadding, spacing } from '@/theme';

type SortKey = 'recommended' | 'price-asc' | 'price-desc' | 'reviews-desc' | 'reviews-asc' | 'newest';
const SORT_KEYS: Record<SortKey, string> = {
  recommended: 'search.sortRecommended',
  'price-asc': 'search.sortPriceAsc',
  'price-desc': 'search.sortPriceDesc',
  'reviews-desc': 'search.sortReviewsDesc',
  'reviews-asc': 'search.sortReviewsAsc',
  newest: 'search.sortNewest',
};
const TYPE_KEYS: Record<string, string> = {
  Apartment: 'search.typeApartment',
  Studio: 'search.typeStudio',
  Chalet: 'search.typeChalet',
  Villa: 'search.typeVilla',
  Penthouse: 'search.typePenthouse',
  Duplex: 'search.typeDuplex',
};

interface Filters {
  beds: number;
  types: string[];
  priceMin: string;
  priceMax: string;
}
const NO_FILTERS: Filters = { beds: 0, types: [], priceMin: '', priceMax: '' };

/**
 * The website's properties page (Client/src/pages/SearchPage.jsx): "ALL PROPERTIES (128)", the search pill, the
 * website's cards one under another, and the floating Filters | Sort pill. Destination, dates, guests, bedrooms,
 * types and review/newest sorting go to the server; price range and price sorting apply to the loaded homes,
 * exactly as on the website.
 */
export function GuestExplore() {
  const router = useRouter();
  const st = useSiteT();
  const t = useT();
  const insets = useSafeAreaInsets();
  const search = useStaySearch();
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [sort, setSort] = useState<SortKey>('recommended');
  const [sheet, setSheet] = useState<'search' | 'filters' | 'sort' | null>(null);

  const params = useMemo<Omit<UnitListParams, 'limit' | 'offset'>>(
    () => ({
      ...(search.destination && { destination: search.destination }),
      ...(search.project && { project: search.project }),
      ...(search.guests > 1 && { guests: search.guests }),
      ...(search.checkin && search.checkout && { checkin: search.checkin, checkout: search.checkout }),
      ...(filters.beds > 0 && { beds: filters.beds }),
      ...(filters.types.length && { types: filters.types.join(',') }),
      ...((sort === 'reviews-desc' || sort === 'reviews-asc' || sort === 'newest') && { sort }),
    }),
    [search.destination, search.project, search.guests, search.checkin, search.checkout, filters.beds, filters.types, sort]
  );
  const units = useUnits(params);
  const total = units.data?.pages[0]?.total ?? 0;

  const items = useMemo(() => {
    let list: UnitSummary[] = units.data?.pages.flatMap((p) => p.items) ?? [];
    const min = Number(filters.priceMin || 0);
    const max = Number(filters.priceMax || 0);
    if (min > 0 || max > 0) {
      list = list.filter((u) => {
        const price = displayPrice(u) || 0;
        return !(min > 0 && price < min) && !(max > 0 && price > max);
      });
    }
    if (sort === 'price-asc') list = [...list].sort((a, b) => (displayPrice(a) ?? Infinity) - (displayPrice(b) ?? Infinity));
    if (sort === 'price-desc') list = [...list].sort((a, b) => (displayPrice(b) ?? -1) - (displayPrice(a) ?? -1));
    return list;
  }, [units.data, filters.priceMin, filters.priceMax, sort]);

  const filterCount = (filters.beds ? 1 : 0) + (filters.types.length ? 1 : 0) + (filters.priceMin || filters.priceMax ? 1 : 0);
  const where = search.project || search.destination;
  const title = where ? st('search.staysIn', { where }) : st('search.allStays');
  const noun = (n: number) => (n === 1 ? st('search.home') : st('search.homes'));
  const reset = () => {
    setFilters(NO_FILTERS);
    search.clear();
  };

  const header = (
    <View style={styles.header}>
      <View style={styles.crumb}>
        <Eyebrow dot label="Soul" />
        <View style={styles.crumbRule} />
        <AppText variant="index">{st('nav.stays')}</AppText>
      </View>
      <View style={styles.titleRow}>
        <Display lead={title} size={44} style={styles.flexShrink} />
        {units.data ? <AppText variant="index" style={styles.count}>{`(${total})`}</AppText> : null}
      </View>
      <AppText variant="secondary">{units.isLoading ? st('common.loading') : st('search.available', { count: total, noun: noun(total) })}</AppText>
      <View style={styles.pillWrap}>
        <SearchPill onPress={() => setSheet('search')} />
      </View>
    </View>
  );

  return (
    <View style={styles.root}>
      <FlatList
        data={items}
        keyExtractor={(u) => u.id}
        ListHeaderComponent={header}
        contentContainerStyle={[styles.list, { paddingTop: insets.top + 88, paddingBottom: 140 }]}
        ItemSeparatorComponent={() => <View style={{ height: 48 }} />}
        renderItem={({ item }) => <ListingCard unit={item} swipe onPress={() => router.push(`/guest/unit/${item.slug}`)} />}
        // Big photo cards: render a few at a time and drop the ones far off screen (smoother scrolling).
        initialNumToRender={3}
        maxToRenderPerBatch={3}
        windowSize={7}
        removeClippedSubviews
        onEndReachedThreshold={0.6}
        onEndReached={() => units.hasNextPage && !units.isFetchingNextPage && units.fetchNextPage()}
        refreshControl={<RefreshControl refreshing={units.isRefetching && !units.isFetchingNextPage} onRefresh={() => void units.refetch()} tintColor={colors.primary} />}
        ListEmptyComponent={
          units.isLoading ? (
            <View style={styles.skeletons} accessibilityLabel={st('common.loading')} accessibilityRole="progressbar">
              <ListingCardSkeleton />
              <ListingCardSkeleton />
            </View>
          ) : units.error ? (
            <ErrorState title={t('explore.loadError')} message={(units.error as Error).message} onRetry={() => units.refetch()} />
          ) : (
            <View style={styles.empty}>
              <AppText variant="index">(0)</AppText>
              <Display lead={st('search.emptyHomes')} size={36} />
              <AppText variant="secondary">
                {st('search.emptyHintRent')}
                {total > 0 ? ` ${st('search.liveOverall', { count: total, noun: st('search.homes') })}` : ''}
              </AppText>
              <GButton title={st('search.resetFilters')} variant="ghost" onPress={reset} />
            </View>
          )
        }
        ListFooterComponent={
          items.length ? (
            <View style={styles.footer}>
              {units.isFetchingNextPage ? <ActivityIndicator color={colors.primary} /> : null}
              <AppText variant="index">
                {units.hasNextPage ? st('search.showingOf', { shown: items.length, total, noun: st('search.homes') }) : st('search.showingAll', { count: items.length, noun: st('search.homes') })}
              </AppText>
            </View>
          ) : undefined
        }
      />
      <SiteHeader />

      {/* The website's floating Filters | Sort pill. */}
      <View style={styles.floating} pointerEvents="box-none">
        <View style={styles.floatPill}>
          <Pressable accessibilityRole="button" accessibilityLabel={st('search.filters')} onPress={() => setSheet('filters')} style={styles.floatBtn}>
            <AppText variant="label" style={styles.floatText}>
              {st('search.filters')}
            </AppText>
            {filterCount ? (
              <View style={styles.badge}>
                <AppText variant="caption" style={styles.badgeText}>
                  {filterCount}
                </AppText>
              </View>
            ) : null}
          </Pressable>
          <View style={styles.floatRule} />
          <Pressable accessibilityRole="button" accessibilityLabel={st('search.sortPrefix', { label: st(SORT_KEYS[sort]) })} onPress={() => setSheet('sort')} style={styles.floatBtn}>
            <AppText variant="label" style={styles.floatText}>
              {st('search.sort')}
            </AppText>
          </Pressable>
        </View>
      </View>

      <SearchSheet visible={sheet === 'search'} onClose={() => setSheet(null)} onSearch={() => setSheet(null)} />
      <FiltersSheet visible={sheet === 'filters'} value={filters} onClose={() => setSheet(null)} onApply={(f) => (setFilters(f), setSheet(null))} />
      <Modal visible={sheet === 'sort'} title={st('search.sort')} onClose={() => setSheet(null)}>
        <View style={styles.sortList}>
          {(Object.keys(SORT_KEYS) as SortKey[]).map((k) => (
            <Pressable
              key={k}
              accessibilityRole="radio"
              accessibilityState={{ selected: sort === k }}
              onPress={() => (setSort(k), setSheet(null))}
              style={[styles.sortItem, sort === k && styles.sortOn]}
            >
              <AppText variant="label" style={{ color: colors.primary, fontFamily: sort === k ? fonts.semibold : fonts.medium }}>
                {st(SORT_KEYS[k])}
              </AppText>
              {sort === k ? <Icon name="checkmark" size={18} color={colors.primary} /> : null}
            </Pressable>
          ))}
        </View>
      </Modal>
    </View>
  );
}

/** Bedrooms, property type and price range (PropertyFiltersSidebar). */
function FiltersSheet({ visible, value, onClose, onApply }: { visible: boolean; value: Filters; onClose: () => void; onApply: (f: Filters) => void }) {
  const st = useSiteT();
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(visible);
  if (visible !== seen) {
    setSeen(visible);
    if (visible) setDraft(value);
  }
  const toggleType = (t: string) => setDraft((d) => ({ ...d, types: d.types.includes(t) ? d.types.filter((x) => x !== t) : [...d.types, t] }));
  return (
    <Modal visible={visible} title={st('search.filters')} onClose={onClose}>
      <ScrollView style={styles.sheet} contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
        <AppText variant="index">{st('search.bedrooms')}</AppText>
        <View style={styles.chips}>
          {[0, 1, 2, 3, 4, 5, 6].map((n) => (
            <Chip key={n} label={n === 0 ? st('search.any') : n === 6 ? '6+' : st('search.bedsPlus', { n })} selected={draft.beds === n} onPress={() => setDraft((d) => ({ ...d, beds: n }))} />
          ))}
        </View>
        <AppText variant="index">{st('search.rentalType')}</AppText>
        <View style={styles.chips}>
          {Object.entries(TYPE_KEYS).map(([t, key]) => (
            <Chip key={t} label={st(key)} selected={draft.types.includes(t)} onPress={() => toggleType(t)} />
          ))}
        </View>
        <AppText variant="index">{st('search.priceRangeNight')}</AppText>
        <View style={styles.priceRow}>
          <View style={styles.flex}>
            <TextInput label={st('search.min')} value={draft.priceMin} onChangeText={(v) => setDraft((d) => ({ ...d, priceMin: v.replace(/\D/g, '') }))} keyboardType="number-pad" />
          </View>
          <View style={styles.flex}>
            <TextInput label={st('search.max')} value={draft.priceMax} onChangeText={(v) => setDraft((d) => ({ ...d, priceMax: v.replace(/\D/g, '') }))} keyboardType="number-pad" />
          </View>
        </View>
        <View style={styles.sheetActions}>
          <Pressable accessibilityRole="button" onPress={() => setDraft(NO_FILTERS)} style={styles.clear}>
            <AppText variant="label" style={{ color: colors.primary }}>
              {st('search.clearFilters')}
            </AppText>
          </Pressable>
          <GButton title={st('search.filters')} onPress={() => onApply(draft)} />
        </View>
      </ScrollView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.page },
  flex: { flex: 1 },
  flexShrink: { flexShrink: 1 },
  list: { paddingHorizontal: screenPadding },
  header: { gap: spacing.md, paddingBottom: spacing.xl },
  crumb: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.xs },
  crumbRule: { width: 24, height: StyleSheet.hairlineWidth * 2, backgroundColor: 'rgba(22,61,104,0.25)' },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  count: { marginTop: 4 },
  pillWrap: { marginTop: spacing.md, marginHorizontal: -4 },
  skeletons: { gap: 48 },
  empty: { gap: spacing.md, paddingVertical: spacing.xl, alignItems: 'flex-start' },
  footer: { alignItems: 'center', gap: spacing.md, paddingTop: spacing.xxl },
  floating: { position: 'absolute', left: 0, right: 0, bottom: spacing.lg, alignItems: 'center' },
  floatPill: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.band, borderRadius: radii.full, boxShadow: '0 18px 40px -12px rgba(15,44,77,0.55)' },
  floatBtn: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: 22, minHeight: 50 },
  floatText: { color: colors.onBand, fontFamily: fonts.semibold },
  floatRule: { width: StyleSheet.hairlineWidth * 2, height: 22, backgroundColor: 'rgba(255,255,255,0.3)' },
  badge: { minWidth: 20, height: 20, borderRadius: 10, backgroundColor: colors.onBand, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  badgeText: { color: colors.primary, fontFamily: fonts.semibold },
  sortList: { gap: 4, paddingBottom: spacing.sm },
  sortItem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, paddingHorizontal: spacing.md, borderRadius: 16 },
  sortOn: { backgroundColor: colors.surfaceSelected },
  sheet: { maxHeight: 600 },
  sheetBody: { gap: spacing.md, paddingBottom: spacing.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  priceRow: { flexDirection: 'row', gap: spacing.sm },
  sheetActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, marginTop: spacing.xs },
  clear: { minHeight: 44, justifyContent: 'center' },
});
