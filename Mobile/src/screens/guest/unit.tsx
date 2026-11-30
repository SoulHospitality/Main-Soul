import { useLocalSearchParams, useRouter } from 'expo-router';
import { Linking, Pressable, Share, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { Extrapolation, interpolate, SlideInDown, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { enter, EASE_OUT, nativeOnly } from '@/components/motion';
import { env } from '@/config/env';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { toApiError } from '@/api/errors';
import { useUnit } from '@/api/guest-queries';
import { useBookingDraft } from '@/booking/draft';
import { Gallery, Section } from '@/components/guest';
import { AppText, EmptyState, ErrorState, Icon, LoadingIndicator, PrimaryButton } from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { colors, radii, screenPadding, shadows, sizes, spacing } from '@/theme';
import { SaveButton } from './shared';

function Fact({ icon, text }: { icon: React.ComponentProps<typeof Icon>['name']; text: string }) {
  return (
    <View style={styles.fact}>
      <Icon name={icon} size={sizes.iconSm} color={colors.primary} />
      <AppText variant="secondary">{text}</AppText>
    </View>
  );
}

export function UnitDetails() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const router = useRouter();
  const t = useT();
  const f = useFormat();
  const insets = useSafeAreaInsets();
  const unit = useUnit(String(slug));
  const start = useBookingDraft((s) => s.start);
  const { width } = useWindowDimensions();
  const heroHeight = Math.round((width * 3) / 4);
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => {
    scrollY.set(e.contentOffset.y);
  });
  // Photo: slower than the page while scrolling up (parallax), stretches when pulled down.
  const heroStyle = useAnimatedStyle(() => {
    const y = scrollY.get();
    return {
      transform: [
        { translateY: y < 0 ? y / 2 : y * 0.35 },
        { scale: y < 0 ? 1 + -y / heroHeight : 1 },
      ],
    };
  });
  // Title bar fades in once the photo has mostly scrolled away.
  const barStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.get(), [heroHeight * 0.55, heroHeight * 0.8], [0, 1], Extrapolation.CLAMP),
  }));

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/guest/explore'));
  const back = (
    <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={goBack} style={[styles.back, { top: insets.top + spacing.xs }]}>
      <Icon name="chevron-back" />
    </Pressable>
  );

  if (!unit.data) {
    const err = unit.error ? toApiError(unit.error) : null;
    return (
      <SafeAreaView style={styles.root}>
        {back}
        <View style={styles.state}>
          {err?.kind === 'notFound' ? (
            <EmptyState icon="home-outline" title={t('unit.notFound')} />
          ) : err ? (
            <ErrorState title={t('common.offlineError')} message={err.message} onRetry={() => unit.refetch()} />
          ) : (
            <LoadingIndicator label={t('common.loading')} />
          )}
        </View>
      </SafeAreaView>
    );
  }

  const u = unit.data;
  const photos = [...new Set([u.cover_url, ...(u.photo_urls ?? [])].filter(Boolean) as string[])];
  const about = u.the_property || u.short_description;
  const mapUrl = u.location_link || u.project_info?.location_url || (u.lat && u.lng ? `https://maps.google.com/?q=${u.lat},${u.lng}` : null);
  const rules = f.language === 'ar' ? u.project_info?.rules_ar || u.project_info?.rules : u.project_info?.rules;
  const place = [u.project || u.compound, u.area !== (u.project || u.compound) ? u.area : null].filter(Boolean).join(', ');
  const bookable = !u.disable_automatic_reservations;

  return (
    <View style={styles.root}>
      <Animated.ScrollView onScroll={onScroll} scrollEventThrottle={16} contentContainerStyle={{ paddingBottom: 120 + insets.bottom }}>
        <Animated.View style={heroStyle}>
          <Gallery photos={photos} title={u.title} />
        </Animated.View>
        <Animated.View entering={enter(1)} style={styles.body}>
          <View style={styles.titleRow}>
            <AppText variant="title" style={styles.flex}>
              {u.title}
            </AppText>
          </View>
          {place ? <Fact icon="location-outline" text={place} /> : null}
          <View style={styles.facts}>
            {u.guests ? <Fact icon="people-outline" text={t('common.guests', { count: u.guests })} /> : null}
            {u.beds ? <Fact icon="bed-outline" text={t('common.beds', { count: u.beds })} /> : null}
            {u.baths ? <Fact icon="water-outline" text={t('common.baths', { count: u.baths })} /> : null}
            {u.size_m2 ? <Fact icon="resize-outline" text={t('unit.size', { size: u.size_m2 })} /> : null}
            {u.view ? <Fact icon="eye-outline" text={t('unit.view', { view: u.view })} /> : null}
          </View>
          {u.min_nights && u.min_nights > 1 ? <AppText variant="secondary">{t('unit.minNights', { count: u.min_nights })}</AppText> : null}

          {about ? (
            <Section title={t('unit.about')}>
              <AppText variant="body" selectable>
                {about}
              </AppText>
            </Section>
          ) : null}

          {u.amenities?.length ? (
            <Section title={t('unit.amenities')}>
              <View style={styles.tags}>
                {u.amenities.map((a) => (
                  <View key={a} style={styles.tag}>
                    <AppText variant="secondary">{a}</AppText>
                  </View>
                ))}
              </View>
            </Section>
          ) : null}

          {u.facilities?.length ? (
            <Section title={t('unit.compound')}>
              {u.facilities.slice(0, 12).map((x) => (
                <Fact key={x} icon="checkmark-circle-outline" text={x} />
              ))}
            </Section>
          ) : null}

          {mapUrl || u.project_info?.address ? (
            <Section title={t('unit.location')}>
              {u.project_info?.address ? <AppText variant="body">{u.project_info.address}</AppText> : null}
              {mapUrl ? (
                <Pressable accessibilityRole="link" onPress={() => Linking.openURL(mapUrl)} style={styles.link}>
                  <Icon name="map-outline" color={colors.primary} />
                  <AppText variant="label" style={{ color: colors.primary }}>
                    {t('unit.openMap')}
                  </AppText>
                </Pressable>
              ) : null}
            </Section>
          ) : null}

          {rules ? (
            <Section title={t('unit.rules')}>
              <AppText variant="body" selectable>
                {rules}
              </AppText>
            </Section>
          ) : null}
          {u.beach_policy?.enabled ? <AppText variant="secondary">{t('unit.beachAccess')}</AppText> : null}
        </Animated.View>
      </Animated.ScrollView>
      <Animated.View pointerEvents="none" style={[styles.topBar, { height: insets.top + sizes.headerHeight + spacing.xs, paddingTop: insets.top }, barStyle]}>
        <AppText variant="bodyStrong" numberOfLines={1} style={styles.topTitle}>
          {u.title}
        </AppText>
      </Animated.View>
      {back}
      <View style={[styles.topActions, { top: insets.top + spacing.xs }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('unit.share')}
          onPress={() => Share.share({ message: `${t('unit.shareText', { title: u.title })}\n${env.apiUrl}/listings/${u.slug}` }).catch(() => {})}
          style={styles.roundBtn}
        >
          <Icon name="share-outline" />
        </Pressable>
        <SaveButton unit={u} />
      </View>
      <Animated.View entering={nativeOnly(SlideInDown.duration(320).easing(EASE_OUT))} style={[styles.bar, { paddingBottom: insets.bottom + spacing.sm }]}>
        <View style={styles.flex}>
          {u.from_price ? (
            <AppText variant="heading">
              {f.money(u.from_price, u.price_currency)}
              <AppText variant="secondary">{` ${t('common.perNight')}`}</AppText>
            </AppText>
          ) : null}
          {!bookable ? <AppText variant="caption">{t('unit.onlineDisabled')}</AppText> : null}
        </View>
        {bookable ? (
          <PrimaryButton
            title={t('unit.book')}
            onPress={() => {
              start(u.slug, u.title);
              router.push(`/guest/book/${u.slug}`);
            }}
          />
        ) : (
          <PrimaryButton title={t('home.contact')} onPress={() => router.navigate('/guest/support')} />
        )}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.page },
  state: { flex: 1, justifyContent: 'center' },
  back: {
    position: 'absolute',
    left: spacing.md,
    width: sizes.touchTarget,
    height: sizes.touchTarget,
    borderRadius: radii.full,
    backgroundColor: 'rgba(255,255,255,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { padding: screenPadding, gap: spacing.lg, backgroundColor: colors.page, borderTopLeftRadius: radii.lg, borderTopRightRadius: radii.lg, marginTop: -radii.lg },
  topBar: { position: 'absolute', left: 0, right: 0, top: 0, justifyContent: 'center', backgroundColor: colors.surface, boxShadow: shadows.card, paddingLeft: 72, paddingRight: 128 },
  topTitle: {},
  topActions: { position: 'absolute', right: spacing.md, flexDirection: 'row', gap: spacing.xs },
  roundBtn: { width: sizes.touchTarget, height: sizes.touchTarget, borderRadius: radii.full, backgroundColor: 'rgba(255,255,255,0.92)', alignItems: 'center', justifyContent: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.xs },
  flex: { flex: 1 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.md, rowGap: spacing.xs },
  fact: { flexDirection: 'row', alignItems: 'center', gap: spacing.xxs },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  tag: { backgroundColor: colors.surface, borderRadius: radii.full, paddingHorizontal: spacing.sm, paddingVertical: spacing.xxs, borderWidth: 1, borderColor: colors.border },
  link: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: sizes.touchTarget },
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: screenPadding,
    paddingTop: spacing.sm,
    backgroundColor: colors.surface,
    boxShadow: shadows.raised,
  },
});
