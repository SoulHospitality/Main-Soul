import { useRouter } from 'expo-router';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { toApiError } from '@/api/errors';
import { useWishlist } from '@/api/guest-queries';
import { useSession } from '@/auth/session-store';
import { UnitCard } from '@/components/guest';
import { AppHeader, EmptyState, ErrorState, LoadingIndicator } from '@/components/ui';
import { useT } from '@/i18n';
import { colors, screenPadding, spacing } from '@/theme';
import { SaveButton, SignInPrompt } from './shared';

/** Saved stays, as stored on the server. */
export function Wishlist() {
  const router = useRouter();
  const t = useT();
  const signedIn = useSession((s) => s.status === 'guest');
  const list = useWishlist();
  const back = () => (router.canGoBack() ? router.back() : router.replace('/guest/profile'));
  return (
    <View style={styles.root}>
      <AppHeader title={t('wishlist.title')} onBack={back} />
      {!signedIn ? (
        <View style={styles.pad}>
          <SignInPrompt title={t('wishlist.title')} message={t('wishlist.signIn')} />
        </View>
      ) : (
        <FlatList
          data={list.data ?? []}
          keyExtractor={(w) => String(w.listing_wp_id)}
          contentContainerStyle={styles.list}
          ItemSeparatorComponent={() => <View style={{ height: spacing.md }} />}
          refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} tintColor={colors.primary} />}
          renderItem={({ item }) => {
            const slug = item.slug || item.listing_slug || '';
            const unit = {
              id: String(item.listing_wp_id), slug, title: item.title || slug, compound: item.compound, project: null, area: null,
              beds: item.beds, baths: null, guests: item.guests, cover_url: item.cover_url, photo_urls: null, wp_post_id: item.listing_wp_id,
              featured: false, property_type: null, price_currency: null, from_price: null, min_nights: null, average_rating: null, review_count: null,
            };
            return <UnitCard unit={unit} onPress={() => slug && router.push(`/guest/unit/${slug}`)} trailing={<SaveButton unit={unit} />} />;
          }}
          ListEmptyComponent={
            list.isLoading ? (
              <LoadingIndicator label={t('common.loading')} />
            ) : list.error ? (
              <ErrorState title={t('common.offlineError')} message={toApiError(list.error).message} onRetry={() => list.refetch()} />
            ) : (
              <EmptyState icon="heart-outline" title={t('wishlist.emptyTitle')} message={t('wishlist.emptyBody')} actionLabel={t('bookings.explore')} onAction={() => router.navigate('/guest/explore')} />
            )
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.page },
  pad: { flex: 1, padding: screenPadding },
  list: { padding: screenPadding, paddingBottom: spacing.xxxl, flexGrow: 1 },
});
