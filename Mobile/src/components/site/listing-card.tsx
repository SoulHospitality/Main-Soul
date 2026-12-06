import { Image } from 'expo-image';
import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import type { UnitSummary } from '@/api/endpoints/guest';
import { gradient } from '@/components/gradient';
import { PressScale } from '@/components/motion';
import { AppText, Icon, type IconName } from '@/components/ui';
import { useFormat } from '@/i18n';
import { useSiteT } from '@/i18n/site';
import { colors, fonts, radii, spacing } from '@/theme';
import { SaveButton } from '../../screens/guest/shared';
import { photo } from '@/lib/photo';

/** Photos in the website card's order: cover first, then the rest, at most six (Client/src/components/ListingCard.jsx). */
export function cardPhotos(u: Pick<UnitSummary, 'cover_url' | 'photo_urls'>): string[] {
  const list: string[] = [];
  if (u.cover_url) list.push(u.cover_url);
  for (const url of u.photo_urls ?? []) if (url && !list.includes(url)) list.push(url);
  return list.slice(0, 6);
}

/** The website's display price: from_price (ListingCard getDisplayPriceEgp). */
export function displayPrice(u: UnitSummary): number | null {
  const n = Number(u.from_price ?? 0);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * The website's listing card: 4 : 3.4 photo with rounded corners, rating pill, glass heart and photo bars; then the
 * place in spaced capitals with the review count, the title, and beds · baths · guests with the nightly price.
 * `swipe` lets guests swipe through the photos (lists); rails show the first photo.
 */
export function ListingCard({ unit, onPress, swipe = false }: { unit: UnitSummary; onPress: () => void; swipe?: boolean }) {
  const st = useSiteT();
  const f = useFormat();
  const photos = cardPhotos(unit);
  const [index, setIndex] = useState(0);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const w = size.w;
  const rating = Number(unit.average_rating || 0);
  const reviews = Number(unit.review_count || 0);
  const place = [...new Set([unit.compound, unit.area].filter(Boolean))].join(' · ') || 'North Coast, Egypt';
  const price = displayPrice(unit);
  const specs = (
    [
      (unit.beds ?? 0) > 0 ? ['bed-outline', unit.beds] : null,
      (unit.baths ?? 0) > 0 ? ['water-outline', unit.baths] : null,
      (unit.guests ?? 0) > 0 ? ['people-outline', unit.guests] : null,
    ] as ([IconName, number] | null)[]
  ).filter((x) => x !== null);

  const onLayout = (e: LayoutChangeEvent) => setSize({ w: Math.round(e.nativeEvent.layout.width), h: Math.round(e.nativeEvent.layout.height) });

  // With swipe, the photos sit outside the card button: inside it the button takes the touch on a phone and
  // the sideways swipe never reaches the photo strip. Screen readers use the card button below instead.
  const photoArea = (
    <View style={styles.photo} onLayout={onLayout} accessibilityElementsHidden={swipe} importantForAccessibility={swipe ? 'no-hide-descendants' : 'auto'}>
      {photos.length && swipe && w > 0 ? (
        <FlatList
          data={photos}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          keyExtractor={(p) => p}
          onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / w))}
          decelerationRate="fast"
          disableIntervalMomentum
          renderItem={({ item }) => (
            <Pressable onPress={onPress} accessible={false}>
              <Image source={{ uri: photo(item, 720) }} style={{ width: size.w, height: size.h }} contentFit="cover" transition={200} recyclingKey={item} />
            </Pressable>
          )}
          style={StyleSheet.absoluteFill}
        />
      ) : photos[0] ? (
        <Image source={{ uri: photo(photos[0], 720) }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />
      ) : (
        <View style={styles.noPhoto}>
          <AppText variant="secondary">{st('listing.noPhoto')}</AppText>
        </View>
      )}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.shade]} />
      {reviews > 0 ? (
        <View style={styles.rating}>
          <AppText variant="caption" style={styles.ratingText}>{`★ ${rating.toFixed(1)}`}</AppText>
        </View>
      ) : null}
      {photos.length > 1 ? (
        <View style={styles.bars} pointerEvents="none">
          {photos.map((p, i) => (
            <View key={p} style={[styles.bar, { backgroundColor: i === index ? colors.onBand : 'rgba(255,255,255,0.35)' }]} />
          ))}
        </View>
      ) : null}
    </View>
  );

  return (
    <View style={styles.card}>
    {swipe ? photoArea : null}
    <PressScale accessibilityRole="button" accessibilityLabel={`${unit.title}, ${place}`} onPress={onPress} scaleTo={0.985}>
      {swipe ? null : photoArea}

      <View style={styles.text}>
        <View style={styles.metaRow}>
          <AppText variant="index" numberOfLines={1} style={styles.flex}>
            {place}
          </AppText>
          <AppText variant="caption" style={styles.reviews}>
            {reviews > 0 ? st('listing.reviewCount', { count: reviews }) : st('listing.noReviewsYet')}
          </AppText>
        </View>
        <AppText numberOfLines={1} style={styles.title}>
          {unit.title}
        </AppText>
        <View style={styles.bottom}>
          <View style={styles.specs}>
            {specs.map(([icon, value]) => (
              <View key={icon} style={styles.spec}>
                <Icon name={icon} size={14} color="rgba(22,61,104,0.6)" />
                <AppText variant="caption" style={styles.specValue}>
                  {String(value)}
                </AppText>
              </View>
            ))}
          </View>
          {price ? (
            <AppText style={styles.price}>
              {f.money(price, unit.price_currency)}
              <AppText variant="caption" style={styles.perNight}>{` ${st('listing.perNightShort')}`}</AppText>
            </AppText>
          ) : (
            <AppText variant="caption">{st('listing.viewPricing')}</AppText>
          )}
        </View>
      </View>
    </PressScale>
      {/* Outside the card button: a button can't hold another button. */}
      <View style={styles.heart}>
        <SaveButton unit={unit} glass />
      </View>
    </View>
  );
}

/** Grey placeholder in the card's shape while homes load. */
export function ListingCardSkeleton() {
  return (
    <View style={styles.card}>
      <View style={[styles.photo, { backgroundColor: colors.sand }]} />
      <View style={[styles.text, { gap: 10 }]}>
        <View style={[styles.skel, { width: '50%', height: 12 }]} />
        <View style={[styles.skel, { width: '75%', height: 20 }]} />
        <View style={[styles.skel, { width: '100%', height: 16 }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {},
  flex: { flex: 1 },
  photo: { aspectRatio: 4 / 3.4, borderRadius: 24, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: colors.sand },
  noPhoto: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  shade: { opacity: 0.7, ...gradient('linear-gradient(0deg, rgba(12,36,64,0.45) 0%, rgba(12,36,64,0) 50%, rgba(12,36,64,0.1) 100%)') },
  rating: { position: 'absolute', left: 12, top: 12, backgroundColor: 'rgba(255,255,255,0.95)', borderRadius: radii.full, paddingHorizontal: 10, paddingVertical: 6 },
  ratingText: { color: colors.primary, fontFamily: fonts.semibold },
  heart: { position: 'absolute', right: 8, top: 8 },
  bars: { position: 'absolute', left: 16, right: 16, bottom: 14, flexDirection: 'row', gap: 4 },
  bar: { flex: 1, height: 2, borderRadius: 1 },
  text: { paddingHorizontal: spacing.xxs, paddingTop: spacing.md },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  reviews: { color: colors.textSecondary, fontFamily: fonts.regular },
  title: { marginTop: 6, fontFamily: fonts.medium, fontSize: 23, lineHeight: 28, color: colors.primary },
  bottom: {
    marginTop: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderStrong,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  specs: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1 },
  spec: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  specValue: { color: colors.primary, fontFamily: fonts.medium, fontSize: 12.5 },
  price: { fontFamily: fonts.semibold, fontSize: 17, lineHeight: 20, color: colors.primary },
  perNight: { color: colors.textSecondary, fontFamily: fonts.regular },
  skel: { borderRadius: 4, backgroundColor: colors.sand },
});
