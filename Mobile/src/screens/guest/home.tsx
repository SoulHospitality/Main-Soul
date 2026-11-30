import { Image } from 'expo-image';
import { useFocusEffect, useRouter } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import { useCallback } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCatalog, useFeatured, useOffers } from '@/api/guest-queries';
import { useSession } from '@/auth/session-store';
import { Section, UnitCard } from '@/components/guest';
import { enter, PressScale, Pulse } from '@/components/motion';
import { AppText, Card, ErrorState, Icon, SecondaryButton } from '@/components/ui';
import { useT } from '@/i18n';
import { colors, radii, screenPadding, shadows, sizes, spacing } from '@/theme';
import { guestStyles, SaveButton } from './shared';

const HERO_HEIGHT = 300;

function greetingKey(hour = new Date().getHours()): 'home.morning' | 'home.afternoon' | 'home.evening' {
  if (hour < 12) return 'home.morning';
  if (hour < 18) return 'home.afternoon';
  return 'home.evening';
}

export function GuestHome() {
  const router = useRouter();
  const t = useT();
  const insets = useSafeAreaInsets();
  const guest = useSession((s) => s.guestUser);
  const featured = useFeatured();
  const catalog = useCatalog();
  const offers = useOffers();
  const firstName = guest?.user_metadata?.full_name?.split(' ')[0];
  const refreshing = featured.isRefetching || catalog.isRefetching;
  const refresh = () => void Promise.all([featured.refetch(), catalog.refetch(), offers.refetch()]);
  const destinations = (catalog.data?.items ?? []).filter((p) => p.image_url);

  // Light status bar over the photo while Home is in front; dark everywhere else.
  useFocusEffect(
    useCallback(() => {
      setStatusBarStyle('light');
      return () => setStatusBarStyle('dark');
    }, []),
  );

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.onPrimary} progressViewOffset={insets.top} />}
    >
      {/* Hero: the coast, a greeting, and the one thing most guests came to do. */}
      <View style={styles.hero}>
        <Image source={require('../../../assets/images/brand/coast-1.jpg')} style={StyleSheet.absoluteFill} contentFit="cover" accessibilityIgnoresInvertColors />
        <View style={styles.scrim} />
        <Animated.View entering={enter(0)} style={[styles.heroCopy, { paddingTop: insets.top + spacing.md }]}>
          <View style={styles.logoChip}>
            <Image source={require('../../../assets/images/brand/soul-logo.png')} style={styles.logo} contentFit="contain" accessibilityLabel="Soul Hospitality" />
          </View>
          <AppText variant="secondary" style={styles.onPhotoSoft}>
            {firstName ? t('home.greetingName', { greeting: t(greetingKey()), name: firstName }) : t(greetingKey())}
          </AppText>
          <AppText variant="display" style={styles.onPhoto} accessibilityRole="header">
            {t('home.title')}
          </AppText>
          <AppText variant="body" style={styles.onPhotoSoft}>
            {t('home.subtitle')}
          </AppText>
        </Animated.View>
      </View>

      <Animated.View entering={enter(1)} style={styles.searchWrap}>
        <PressScale accessibilityRole="search" accessibilityLabel={t('home.where')} onPress={() => router.navigate('/guest/explore')} style={styles.search}>
          <View style={styles.searchIcon}>
            <Icon name="search" color={colors.onPrimary} size={sizes.iconSm} />
          </View>
          <View style={styles.flex}>
            <AppText variant="bodyStrong">{t('home.where')}</AppText>
            <AppText variant="caption">{t('home.whereHint')}</AppText>
          </View>
          <Icon name="options-outline" color={colors.textSecondary} />
        </PressScale>
      </Animated.View>

      <View style={styles.sections}>
        {destinations.length ? (
          <Animated.View entering={enter(2)}>
            <Section title={t('home.destinations')}>
              <FlatList
                horizontal
                style={styles.destinationList}
                data={destinations}
                keyExtractor={(d) => d.id}
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={guestStyles.hRow}
                renderItem={({ item }) => (
                  <PressScale
                    accessibilityRole="button"
                    accessibilityLabel={`${item.name}, ${item.destination}`}
                    onPress={() => router.navigate({ pathname: '/guest/explore', params: { destination: item.destination, project: item.name } })}
                    style={styles.destination}
                  >
                    <Image source={{ uri: item.image_url! }} style={styles.destinationPhoto} contentFit="cover" transition={200} />
                    <View style={styles.destinationLabel}>
                      <AppText variant="label" numberOfLines={1} style={styles.onPhoto}>
                        {item.name}
                      </AppText>
                      <AppText variant="caption" numberOfLines={1} style={styles.onPhotoSoft}>
                        {item.destination}
                      </AppText>
                    </View>
                  </PressScale>
                )}
              />
            </Section>
          </Animated.View>
        ) : catalog.isLoading ? (
          <View style={guestStyles.hRow}>
            <Pulse style={styles.destinationSkeleton} />
          </View>
        ) : null}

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
                data={featured.data.items}
                keyExtractor={(u) => u.id}
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={guestStyles.hRow}
                renderItem={({ item }) => (
                  <UnitCard unit={item} compact onPress={() => router.push(`/guest/unit/${item.slug}`)} trailing={<SaveButton unit={item} />} />
                )}
              />
            ) : featured.error ? (
              <ErrorState title={t('explore.loadError')} message={(featured.error as Error).message} onRetry={() => featured.refetch()} />
            ) : (
              <View style={[guestStyles.hRow, styles.row]} accessibilityLabel={t('common.loading')} accessibilityRole="progressbar">
                <Pulse style={styles.cardSkeleton} />
                <Pulse style={styles.cardSkeleton} />
              </View>
            )}
          </Section>
        </Animated.View>

        <Animated.View entering={enter(4)}>
          <Section title={t('home.howTitle')}>
            <Card>
              {(
                [
                  ['calendar-outline', 'home.step1', 'home.step1Body'],
                  ['paper-plane-outline', 'home.step2', 'home.step2Body'],
                  ['checkmark-done-outline', 'home.step3', 'home.step3Body'],
                ] as const
              ).map(([icon, title, body], i) => (
                <View key={title} style={[styles.step, i > 0 && styles.stepGap]}>
                  <View style={styles.stepIcon}>
                    <Icon name={icon} size={sizes.iconSm} color={colors.primary} />
                  </View>
                  <View style={styles.flex}>
                    <AppText variant="bodyStrong">{`${i + 1}. ${t(title)}`}</AppText>
                    <AppText variant="secondary">{t(body)}</AppText>
                  </View>
                </View>
              ))}
            </Card>
          </Section>
        </Animated.View>

        {offers.data?.length ? (
          <Section title={t('home.offers')}>
            {offers.data.map((o) => (
              <Card key={String(o.id)}>
                <AppText variant="bodyStrong">{o.title_en || o.title}</AppText>
                {o.description ? <AppText variant="secondary">{o.description}</AppText> : null}
              </Card>
            ))}
          </Section>
        ) : null}

        <Animated.View entering={enter(5)}>
          <Card>
            <View style={styles.row}>
              <View style={styles.stepIcon}>
                <Icon name="chatbubble-ellipses-outline" size={sizes.iconSm} color={colors.primary} />
              </View>
              <View style={styles.flex}>
                <AppText variant="bodyStrong">{t('home.help')}</AppText>
                <AppText variant="secondary">{t('home.helpBody')}</AppText>
              </View>
            </View>
            <SecondaryButton title={t('home.contact')} icon="logo-whatsapp" onPress={() => router.navigate('/guest/support')} />
          </Card>
        </Animated.View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.page },
  content: { paddingBottom: spacing.xxxl },
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  hero: { height: HERO_HEIGHT, justifyContent: 'flex-end', overflow: 'hidden', backgroundColor: colors.primary },
  scrim: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(12, 36, 64, 0.48)' },
  heroCopy: { paddingHorizontal: screenPadding, paddingBottom: spacing.xxl + spacing.md, gap: spacing.xxs },
  logoChip: { width: 44, height: 44, borderRadius: radii.md, backgroundColor: 'rgba(255,255,255,0.92)', alignItems: 'center', justifyContent: 'center', marginBottom: spacing.sm },
  logo: { width: 34, height: 34 },
  onPhoto: { color: colors.textInverse },
  onPhotoSoft: { color: 'rgba(255,255,255,0.86)' },
  searchWrap: { marginTop: -spacing.xxl, paddingHorizontal: screenPadding },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 64,
    paddingHorizontal: spacing.md,
    borderRadius: radii.full,
    backgroundColor: colors.surface,
    boxShadow: shadows.overlay,
  },
  searchIcon: { width: 40, height: 40, borderRadius: radii.full, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  sections: { paddingHorizontal: screenPadding, paddingTop: spacing.xl, paddingBottom: screenPadding, gap: spacing.xl },
  destination: { width: 150, height: 190, borderRadius: radii.lg, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: colors.surfaceMuted },
  destinationPhoto: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  destinationLabel: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: spacing.sm, backgroundColor: 'rgba(12, 36, 64, 0.45)' },
  destinationSkeleton: { width: 150, height: 190, borderRadius: radii.lg, backgroundColor: colors.surfaceMuted },
  cardSkeleton: { width: 260, height: 290, borderRadius: radii.lg, backgroundColor: colors.surfaceMuted },
  seeAll: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 32 },
  destinationList: { height: 190, flexGrow: 0 },
  step: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  stepGap: { marginTop: spacing.md },
  stepIcon: { width: 36, height: 36, borderRadius: radii.full, backgroundColor: colors.surfaceSelected, alignItems: 'center', justifyContent: 'center' },
});
