import { Image } from 'expo-image';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText, Icon, type IconName } from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { colors, radii, shadows, sizes, spacing } from '@/theme';

/** The key numbers of a home in one row (guests, bedrooms, bathrooms, size), split by hairlines. */
export function Highlights({ items }: { items: { icon: IconName; value: string; label: string }[] }) {
  if (!items.length) return null;
  return (
    <View style={styles.highlights}>
      {items.map((it, i) => (
        <View key={it.label} style={[styles.highlight, i > 0 && styles.highlightRule]} accessible accessibilityLabel={`${it.value} ${it.label}`}>
          <Icon name={it.icon} size={sizes.iconSm} color={colors.primary} />
          <AppText variant="bodyStrong" style={styles.highlightValue}>
            {it.value}
          </AppText>
          <AppText variant="meta" numberOfLines={1}>
            {it.label}
          </AppText>
        </View>
      ))}
    </View>
  );
}

const AMENITY_ICONS: [RegExp, IconName][] = [
  [/wi-?fi|internet/i, 'wifi-outline'],
  [/pool|swim/i, 'water-outline'],
  [/air|a\/c|\bac\b|condition|cool/i, 'snow-outline'],
  [/heat/i, 'flame-outline'],
  [/park|garage/i, 'car-outline'],
  [/kitchen|cook|oven|microwave|stove/i, 'restaurant-outline'],
  [/fridge|refrigerator/i, 'cube-outline'],
  [/coffee|kettle/i, 'cafe-outline'],
  [/tv|television|netflix|satellite/i, 'tv-outline'],
  [/wash|laundry|dryer|iron/i, 'shirt-outline'],
  [/beach|sea/i, 'umbrella-outline'],
  [/gym|fitness/i, 'barbell-outline'],
  [/balcony|terrace|roof/i, 'sunny-outline'],
  [/garden|lawn/i, 'leaf-outline'],
  [/bbq|grill/i, 'bonfire-outline'],
  [/elevator|lift/i, 'swap-vertical-outline'],
  [/security|guard|safe/i, 'shield-checkmark-outline'],
  [/towel|linen|bed/i, 'bed-outline'],
  [/kid|child|baby|crib/i, 'happy-outline'],
  [/pet/i, 'paw-outline'],
];

function amenityIcon(name: string): IconName {
  return AMENITY_ICONS.find(([re]) => re.test(name))?.[1] ?? 'checkmark-circle-outline';
}

/** Amenities as an icon grid; the first eight show, the rest open in place. */
export function AmenityGrid({ amenities, initial = 8 }: { amenities: string[]; initial?: number }) {
  const t = useT();
  const [all, setAll] = useState(false);
  const shown = all ? amenities : amenities.slice(0, initial);
  return (
    <View style={styles.amenityWrap}>
      <View style={styles.amenities}>
        {shown.map((a) => (
          <View key={a} style={styles.amenity}>
            <Icon name={amenityIcon(a)} size={sizes.iconSm} color={colors.text} />
            <AppText variant="secondary" style={styles.flex} numberOfLines={2}>
              {a}
            </AppText>
          </View>
        ))}
      </View>
      {amenities.length > initial ? (
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: all }} onPress={() => setAll((v) => !v)} style={({ pressed }) => [styles.outline, pressed && styles.pressed]}>
          <AppText variant="label">{all ? t('unit.showLess') : t('unit.showAllAmenities', { count: amenities.length })}</AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Who looks after the home: every stay is run by Soul Hospitality, not a private host. */
export function ManagedBy({ onMessage }: { onMessage: () => void }) {
  const t = useT();
  return (
    <View style={styles.managed}>
      <View style={styles.managedHead}>
        <View style={styles.logoBadge}>
          <Image source={require('../../../assets/images/brand/soul-logo.png')} style={styles.logo} contentFit="contain" accessibilityLabel="Soul Hospitality" />
        </View>
        <View style={styles.flex}>
          <AppText variant="bodyStrong">{t('unit.managedBy')}</AppText>
          <AppText variant="meta">{t('unit.managedReply')}</AppText>
        </View>
      </View>
      <View style={styles.promises}>
        {(
          [
            ['sparkles-outline', t('unit.promiseClean')],
            ['key-outline', t('unit.promiseCheckIn')],
            ['chatbubbles-outline', t('unit.promiseSupport')],
          ] as [IconName, string][]
        ).map(([icon, text]) => (
          <View key={text} style={styles.promise}>
            <Icon name={icon} size={sizes.iconSm} color={colors.primary} />
            <AppText variant="secondary" style={styles.flex}>
              {text}
            </AppText>
          </View>
        ))}
      </View>
      <Pressable accessibilityRole="button" onPress={onMessage} style={({ pressed }) => [styles.outline, pressed && styles.pressed]}>
        <Icon name="chatbubble-ellipses-outline" size={sizes.iconSm} />
        <AppText variant="label">{t('unit.messageTeam')}</AppText>
      </Pressable>
    </View>
  );
}

/** The stay being booked, kept in view through the booking steps: photo, name, place, dates. */
export function TripSummary({ photo, title, place, dates }: { photo?: string | null; title: string; place?: string | null; dates?: string | null }) {
  return (
    <View style={styles.trip} accessible accessibilityLabel={[title, place, dates].filter(Boolean).join(', ')}>
      {photo ? <Image source={{ uri: photo }} style={styles.tripPhoto} contentFit="cover" transition={200} /> : <View style={[styles.tripPhoto, styles.tripPhotoEmpty]} />}
      <View style={styles.flex}>
        {place ? (
          <AppText variant="overline" numberOfLines={1}>
            {place}
          </AppText>
        ) : null}
        <AppText variant="bodyStrong" numberOfLines={2}>
          {title}
        </AppText>
        {dates ? <AppText variant="meta">{dates}</AppText> : null}
      </View>
    </View>
  );
}

/** A calendar-leaf date (month over day) for trip cards. */
export function DateBlock({ date, muted }: { date: string; muted?: boolean }) {
  const f = useFormat();
  const d = String(date).slice(0, 10);
  return (
    <View style={[styles.dateBlock, muted && styles.dateBlockMuted]}>
      <AppText variant="overline" style={[styles.dateMonth, muted && styles.dateMonthMuted]}>
        {f.date(d, { month: 'short' })}
      </AppText>
      <AppText variant="stat" style={[styles.dateDay, muted && styles.dateDayMuted]}>
        {f.date(d, { day: 'numeric' })}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  highlights: { flexDirection: 'row', backgroundColor: colors.surface, borderRadius: radii.lg, paddingVertical: spacing.sm, boxShadow: shadows.card },
  highlight: { flex: 1, alignItems: 'center', gap: 2, paddingHorizontal: spacing.xxs },
  highlightRule: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.border },
  highlightValue: { marginTop: 2 },
  amenityWrap: { gap: spacing.md },
  amenities: { flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.md },
  amenity: { width: '50%', flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingRight: spacing.sm },
  outline: {
    minHeight: sizes.controlHeightCompact,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
  },
  pressed: { backgroundColor: colors.surfaceMuted },
  managed: { backgroundColor: colors.surface, borderRadius: radii.lg, padding: spacing.md, gap: spacing.md, boxShadow: shadows.card },
  managedHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  logoBadge: { width: 52, height: 52, borderRadius: radii.full, backgroundColor: colors.page, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  logo: { width: 34, height: 34 },
  promises: { gap: spacing.sm },
  promise: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  trip: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.surface, borderRadius: radii.lg, padding: spacing.xs, paddingRight: spacing.md, boxShadow: shadows.card },
  tripPhoto: { width: 76, height: 76, borderRadius: radii.md },
  tripPhotoEmpty: { backgroundColor: colors.surfaceMuted },
  dateBlock: { width: 56, borderRadius: radii.md, backgroundColor: colors.band, alignItems: 'center', paddingVertical: spacing.xs },
  dateBlockMuted: { backgroundColor: colors.surfaceMuted },
  dateMonth: { color: colors.onBandSoft },
  dateMonthMuted: { color: colors.textSecondary },
  dateDay: { color: colors.onBand, fontSize: 24, lineHeight: 28 },
  dateDayMuted: { color: colors.text },
});
