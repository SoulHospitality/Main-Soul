import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useCatalog, useFeatured, useOffers } from '@/api/guest-queries';
import { useSession } from '@/auth/session-store';
import { Section, UnitCard } from '@/components/guest';
import { AppText, Card, ErrorState, Icon, LoadingIndicator, SecondaryButton } from '@/components/ui';
import { useT } from '@/i18n';
import { colors, radii, screenPadding, spacing } from '@/theme';
import { guestStyles, SaveButton } from './shared';

export function GuestHome() {
  const router = useRouter();
  const t = useT();
  const guest = useSession((s) => s.guestUser);
  const featured = useFeatured();
  const catalog = useCatalog();
  const offers = useOffers();
  const firstName = guest?.user_metadata?.full_name?.split(' ')[0];
  const refreshing = featured.isRefetching || catalog.isRefetching;
  const refresh = () => void Promise.all([featured.refetch(), catalog.refetch(), offers.refetch()]);
  const destinations = (catalog.data?.items ?? []).filter((p) => p.image_url);

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.root}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}
      >
        <View style={styles.intro}>
          <Image source={require('../../../assets/images/brand/soul-logo.png')} style={styles.logo} contentFit="contain" accessibilityLabel="Soul Hospitality" />
          <AppText variant="display">{firstName ? t('home.greeting', { name: firstName }) : t('home.title')}</AppText>
          <AppText variant="secondary">{t('home.subtitle')}</AppText>
        </View>

        <Card onPress={() => router.navigate('/guest/explore')} accessibilityLabel={t('home.search')}>
          <View style={styles.row}>
            <Icon name="search-outline" color={colors.primary} />
            <AppText variant="bodyStrong" style={styles.flex}>
              {t('home.search')}
            </AppText>
            <Icon name="options-outline" color={colors.textSecondary} />
          </View>
        </Card>

        {destinations.length ? (
          <Section title={t('home.destinations')}>
            <FlatList
              horizontal
              data={destinations}
              keyExtractor={(d) => d.id}
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={guestStyles.hRow}
              renderItem={({ item }) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${item.name}, ${item.destination}`}
                  onPress={() => router.navigate({ pathname: '/guest/explore', params: { destination: item.destination, project: item.name } })}
                  style={styles.destination}
                >
                  <Image source={{ uri: item.image_url! }} style={styles.destinationPhoto} contentFit="cover" transition={150} />
                  <AppText variant="label" numberOfLines={1}>
                    {item.name}
                  </AppText>
                  <AppText variant="caption" numberOfLines={1}>
                    {item.destination}
                  </AppText>
                </Pressable>
              )}
            />
          </Section>
        ) : null}

        <Section
          title={featured.data?.featured === false ? t('explore.title') : t('home.featured')}
          action={<SecondaryButton title={t('common.seeAll')} onPress={() => router.navigate('/guest/explore')} style={styles.seeAll} />}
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
            <View style={styles.loading}>
              <LoadingIndicator label={t('common.loading')} />
            </View>
          )}
        </Section>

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

        <Card>
          <AppText variant="bodyStrong">{t('home.help')}</AppText>
          <AppText variant="secondary">{t('home.helpBody')}</AppText>
          <SecondaryButton title={t('home.contact')} icon="chatbubble-ellipses-outline" onPress={() => router.navigate('/guest/support')} />
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.page },
  content: { padding: screenPadding, gap: spacing.xl, paddingBottom: spacing.xxxl },
  intro: { gap: spacing.xs },
  logo: { width: 44, height: 44 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  flex: { flex: 1 },
  destination: { width: 140, gap: 2 },
  destinationPhoto: { width: 140, height: 104, borderRadius: radii.md, borderCurve: 'continuous', marginBottom: spacing.xxs, backgroundColor: colors.surfaceMuted },
  seeAll: { minHeight: 36, paddingHorizontal: spacing.md },
  loading: { height: 200 },
});
