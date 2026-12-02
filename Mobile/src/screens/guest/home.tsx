import { Image } from 'expo-image';
import { useFocusEffect, useRouter } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import { useCallback, useMemo } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { appSlides } from '@/api/endpoints/guest';
import { useCatalog, useFeatured, useOffers, useSiteContent } from '@/api/guest-queries';
import { useSession } from '@/auth/session-store';
import { HeroSlideshow, Section, toHeroSlides, UnitCard, type HeroSlide } from '@/components/guest';
import { enter, PressScale, Pulse } from '@/components/motion';
import { AppText, ErrorState, Icon, SecondaryButton, type IconName } from '@/components/ui';
import { useI18n, useT } from '@/i18n';
import { gradient } from '@/components/gradient';
import { colors, radii, screenPadding, shadows, sizes, spacing } from '@/theme';
import { SaveButton } from './shared';

const BRAND_SLIDE: HeroSlide = { source: require('../../../assets/images/brand/coast-1.jpg'), seconds: 8 };
const SEARCH_OVERLAP = 34;

function greetingKey(hour = new Date().getHours()): 'home.morning' | 'home.afternoon' | 'home.evening' {
  if (hour < 12) return 'home.morning';
  if (hour < 18) return 'home.afternoon';
  return 'home.evening';
}

/**
 * Guest home: an animated slideshow controlled from the PMS ("Website & app" → Mobile app), a floating search,
 * then destinations, featured stays, how booking works, offers and help. Each section can be switched off there.
 */
export function GuestHome() {
  const router = useRouter();
  const t = useT();
  const language = useI18n((s) => s.language);
  const insets = useSafeAreaInsets();
  const { height: screenH, width } = useWindowDimensions();
  const guest = useSession((s) => s.guestUser);
  const content = useSiteContent();
  const featured = useFeatured();
  const catalog = useCatalog();
  const offers = useOffers();
  const firstName = guest?.user_metadata?.full_name?.split(' ')[0];
  const show = content.data?.app.sections ?? { destinations: true, featured: true, how: true, offers: true, help: true };
  const refreshing = featured.isRefetching || catalog.isRefetching || content.isRefetching;
  const refresh = () => void Promise.all([featured.refetch(), catalog.refetch(), offers.refetch(), content.refetch()]);
  const destinations = (catalog.data?.items ?? []).filter((p) => p.image_url);
  const slides = useMemo(() => {
    const fromPms = toHeroSlides(appSlides(content.data), language);
    return fromPms.length ? fromPms : [BRAND_SLIDE];
  }, [content.data, language]);
  const heroHeight = Math.round(Math.min(620, Math.max(440, screenH * 0.62)));
  const cardWidth = Math.min(300, width * 0.74);

  // Light status bar over the photo while Home is in front; dark everywhere else.
  useFocusEffect(
    useCallback(() => {
      setStatusBarStyle('light');
      return () => setStatusBarStyle('dark');
    }, []),
  );

  const greeting = firstName ? t('home.greetingName', { greeting: t(greetingKey()), name: firstName }) : t(greetingKey());

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.onPrimary} progressViewOffset={insets.top} />}
    >
      <HeroSlideshow
        slides={slides}
        height={heroHeight}
        fallbackTitle={t('home.title')}
        fallbackSubtitle={t('home.subtitle')}
        bottomInset={SEARCH_OVERLAP}
        top={
          <View style={[styles.topBar, { paddingTop: insets.top + spacing.sm }]}>
            <View style={styles.logoChip}>
              <Image source={require('../../../assets/images/brand/soul-logo.png')} style={styles.logo} contentFit="contain" accessibilityLabel="Soul Hospitality" />
            </View>
            <AppText variant="label" style={styles.greeting} numberOfLines={1}>
              {greeting}
            </AppText>
          </View>
        }
      />

      {/* Search: one card, three questions (where, when, who), like the booking apps guests already know. */}
      <Animated.View entering={enter(1)} style={styles.searchWrap}>
        <PressScale accessibilityRole="search" accessibilityLabel={t('home.where')} onPress={() => router.navigate('/guest/explore')} style={styles.search}>
          <View style={styles.searchIcon}>
            <Icon name="search" color={colors.onPrimary} size={sizes.iconSm} />
          </View>
          <View style={styles.flex}>
            <AppText variant="bodyStrong">{t('home.where')}</AppText>
            <AppText variant="meta" numberOfLines={1}>
              {t('home.whereHint')}
            </AppText>
          </View>
          <View style={styles.searchFilter}>
            <Icon name="options-outline" size={sizes.iconSm} color={colors.text} />
          </View>
        </PressScale>
      </Animated.View>

      <View style={styles.sections}>
        {show.destinations && destinations.length ? (
          <Animated.View entering={enter(2)}>
            <Section title={t('home.destinations')}>
              <FlatList
                horizontal
                style={[styles.destinationList, styles.bleed]}
                data={destinations}
                keyExtractor={(d) => d.id}
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.hRow}
                renderItem={({ item }) => (
                  <PressScale
                    accessibilityRole="button"
                    accessibilityLabel={`${item.name}, ${item.destination}`}
                    onPress={() => router.navigate({ pathname: '/guest/explore', params: { destination: item.destination, project: item.name } })}
                    style={styles.destination}
                  >
                    <Image source={{ uri: item.image_url! }} style={styles.fill} contentFit="cover" transition={250} />
                    <View style={styles.destinationShade} />
                    <View style={styles.destinationLabel}>
                      <AppText variant="bodyStrong" numberOfLines={1} style={styles.onPhoto}>
                        {item.name}
                      </AppText>
                      <View style={styles.row}>
                        <Icon name="location" size={12} color="rgba(255,255,255,0.85)" />
                        <AppText variant="caption" numberOfLines={1} style={styles.onPhotoSoft}>
                          {item.destination}
                        </AppText>
                      </View>
                    </View>
                  </PressScale>
                )}
              />
            </Section>
          </Animated.View>
        ) : show.destinations && catalog.isLoading ? (
          <View style={[styles.row, { gap: spacing.sm }]}>
            <Pulse style={styles.destinationSkeleton} />
            <Pulse style={styles.destinationSkeleton} />
          </View>
        ) : null}

        {show.featured ? (
          <Animated.View entering={enter(3)}>
            <Section
              title={featured.data?.featured === false ? t('explore.title') : t('home.featured')}
              action={
                <Pressable accessibilityRole="link" accessibilityLabel={t('common.seeAll')} onPress={() => router.navigate('/guest/explore')} hitSlop={12} style={styles.seeAll}>
                  <AppText variant="label" style={{ color: colors.primary }}>
                    {t('common.seeAll')}
                  </AppText>
                  <Icon name="chevron-forward" size={16} color={colors.primary} />
                </Pressable>
              }
            >
              {featured.data ? (
                <FlatList
                  horizontal
                  style={styles.bleed}
                  data={featured.data.items}
                  keyExtractor={(u) => u.id}
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.hRow}
                  snapToInterval={cardWidth + spacing.sm}
                  decelerationRate="fast"
                  renderItem={({ item }) => (
                    <View style={{ width: cardWidth }}>
                      <UnitCard unit={item} compact onPress={() => router.push(`/guest/unit/${item.slug}`)} trailing={<SaveButton unit={item} />} />
                    </View>
                  )}
                />
              ) : featured.error ? (
                <ErrorState title={t('explore.loadError')} message={(featured.error as Error).message} onRetry={() => featured.refetch()} />
              ) : (
                <View style={[styles.row, { gap: spacing.sm }]} accessibilityLabel={t('common.loading')} accessibilityRole="progressbar">
                  <Pulse style={[styles.cardSkeleton, { width: cardWidth }]} />
                  <Pulse style={[styles.cardSkeleton, { width: cardWidth }]} />
                </View>
              )}
            </Section>
          </Animated.View>
        ) : null}

        {show.how ? (
          <Animated.View entering={enter(4)}>
            <Section title={t('home.howTitle')}>
              <View style={styles.steps}>
                {(
                  [
                    ['calendar', 'home.step1', 'home.step1Body'],
                    ['paper-plane', 'home.step2', 'home.step2Body'],
                    ['checkmark-done', 'home.step3', 'home.step3Body'],
                  ] as const
                ).map(([icon, title, body], i) => (
                  <View key={title} style={styles.step}>
                    <View style={styles.stepNumber}>
                      <Icon name={icon as IconName} size={sizes.iconSm} color={colors.onPrimary} />
                    </View>
                    <View style={styles.flex}>
                      <AppText variant="overline">{`${i + 1} / 3`}</AppText>
                      <AppText variant="bodyStrong">{t(title)}</AppText>
                      <AppText variant="meta">{t(body)}</AppText>
                    </View>
                  </View>
                ))}
              </View>
            </Section>
          </Animated.View>
        ) : null}

        {show.offers && offers.data?.length ? (
          <Section title={t('home.offers')}>
            {offers.data.map((o) => (
              <View key={String(o.id)} style={styles.offer}>
                {o.image_url ? <Image source={{ uri: o.image_url }} style={styles.offerPhoto} contentFit="cover" transition={200} /> : null}
                <View style={styles.offerBody}>
                  <View style={styles.offerTag}>
                    <Icon name="pricetag" size={12} color={colors.primary} />
                  </View>
                  <AppText variant="bodyStrong">{o.title_en || o.title}</AppText>
                  {o.description ? <AppText variant="meta">{o.description}</AppText> : null}
                </View>
              </View>
            ))}
          </Section>
        ) : null}

        {show.help ? (
          <Animated.View entering={enter(5)} style={styles.help}>
            <View style={styles.row}>
              <View style={styles.helpIcon}>
                <Icon name="chatbubble-ellipses" size={sizes.iconSm} color={colors.onPrimary} />
              </View>
              <View style={styles.flex}>
                <AppText variant="heading" style={styles.onBand}>
                  {t('home.help')}
                </AppText>
                <AppText variant="meta" style={styles.onBandSoft}>
                  {t('home.helpBody')}
                </AppText>
              </View>
            </View>
            <SecondaryButton title={t('home.contact')} icon="logo-whatsapp" onPress={() => router.navigate('/guest/support')} />
          </Animated.View>
        ) : null}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.page },
  content: { paddingBottom: spacing.xxxl },
  flex: { flex: 1 },
  fill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.xxs + 2 },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: screenPadding },
  logoChip: { width: 40, height: 40, borderRadius: radii.md, backgroundColor: 'rgba(255,255,255,0.94)', alignItems: 'center', justifyContent: 'center' },
  logo: { width: 30, height: 30 },
  greeting: { flex: 1, color: colors.onBand },
  onPhoto: { color: colors.textInverse },
  onPhotoSoft: { color: 'rgba(255,255,255,0.86)' },
  onBand: { color: colors.onBand },
  onBandSoft: { color: colors.onBandSoft },
  searchWrap: { marginTop: -SEARCH_OVERLAP, paddingHorizontal: screenPadding },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 66,
    paddingLeft: spacing.sm,
    paddingRight: spacing.sm,
    borderRadius: radii.full,
    backgroundColor: colors.surface,
    boxShadow: shadows.overlay,
  },
  searchIcon: { width: 44, height: 44, borderRadius: radii.full, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  searchFilter: { width: 40, height: 40, borderRadius: radii.full, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center' },
  sections: { paddingHorizontal: screenPadding, paddingTop: spacing.xl, paddingBottom: screenPadding, gap: spacing.xl },
  destinationList: { height: 200, flexGrow: 0 },
  destination: { width: 156, height: 200, borderRadius: radii.lg + 4, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: colors.surfaceMuted },
  destinationShade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '60%', ...gradient('linear-gradient(180deg, rgba(12, 36, 64, 0) 0%, rgba(12, 36, 64, 0.75) 100%)') },
  bleed: { marginHorizontal: -screenPadding },
  hRow: { gap: spacing.sm, paddingHorizontal: screenPadding },
  offer: { flexDirection: 'row', backgroundColor: colors.surface, borderRadius: radii.lg, overflow: 'hidden', boxShadow: shadows.card },
  offerPhoto: { width: 108, alignSelf: 'stretch', minHeight: 108 },
  offerBody: { flex: 1, padding: spacing.md, gap: spacing.xxs },
  offerTag: { width: 26, height: 26, borderRadius: radii.full, backgroundColor: colors.surfaceSelected, alignItems: 'center', justifyContent: 'center', marginBottom: 2 },
  destinationLabel: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: spacing.sm, gap: 2 },
  destinationSkeleton: { width: 156, height: 200, borderRadius: radii.lg + 4, backgroundColor: colors.surfaceMuted },
  cardSkeleton: { height: 290, borderRadius: radii.lg, backgroundColor: colors.surfaceMuted },
  seeAll: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 32 },
  steps: { gap: spacing.sm },
  step: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, padding: spacing.md - 2, borderRadius: radii.lg, borderCurve: 'continuous', backgroundColor: colors.surface, boxShadow: shadows.card },
  stepNumber: { width: 40, height: 40, borderRadius: radii.md, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  help: { gap: spacing.md, padding: spacing.md, borderRadius: radii.lg + 4, borderCurve: 'continuous', backgroundColor: colors.band },
  helpIcon: { width: 40, height: 40, borderRadius: radii.md, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' },
});
