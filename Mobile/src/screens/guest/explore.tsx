import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useCatalog, useUnits } from '@/api/guest-queries';
import { Chip, UnitCard } from '@/components/guest';
import { Pulse } from '@/components/motion';
import { AppText, EmptyState, ErrorState, SearchInput, SecondaryButton, Segmented } from '@/components/ui';
import { useT } from '@/i18n';
import { colors, radii, screenPadding, spacing } from '@/theme';
import { SaveButton } from './shared';

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

const GUEST_OPTIONS = [2, 4, 6, 8];

export function GuestExplore() {
  const t = useT();
  const router = useRouter();
  const params = useLocalSearchParams<{ destination?: string; project?: string }>();
  const [q, setQ] = useState('');
  const [destination, setDestination] = useState<string | undefined>(params.destination);
  const [project, setProject] = useState<string | undefined>(params.project);
  const [guests, setGuests] = useState<number | undefined>();
  const query = useDebounced(q.trim(), 400);

  // Opening Explore from a Home destination sets its filters (state adjusted during render, not in an effect).
  const linkKey = `${params.destination ?? ''}|${params.project ?? ''}`;
  const [seenLink, setSeenLink] = useState(linkKey);
  if (linkKey !== seenLink) {
    setSeenLink(linkKey);
    if (params.destination) setDestination(params.destination);
    setProject(params.project);
  }

  const catalog = useCatalog();
  const filters = useMemo(
    () => ({ ...(query && { q: query }), ...(destination && { destination }), ...(project && { project }), ...(guests && { guests }) }),
    [query, destination, project, guests],
  );
  const units = useUnits(filters);
  const items = units.data?.pages.flatMap((p) => p.items) ?? [];
  const total = units.data?.pages[0]?.total ?? 0;
  const projects = destination ? (catalog.data?.projectsByDestination[destination] ?? []) : [];
  const filtered = !!(query || destination || project || guests);
  const clear = () => {
    setQ('');
    setDestination(undefined);
    setProject(undefined);
    setGuests(undefined);
  };

  const header = (
    <View style={styles.header}>
      <AppText variant="title" accessibilityRole="header">
        {t('explore.title')}
      </AppText>
      <SearchInput value={q} onChangeText={setQ} placeholder={t('explore.searchPlaceholder')} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        <Chip label={t('explore.allDestinations')} selected={!destination} onPress={() => (setDestination(undefined), setProject(undefined))} />
        {(catalog.data?.destinations ?? []).map((d) => (
          <Chip key={d} label={d} selected={destination === d} onPress={() => (setDestination(d), setProject(undefined))} />
        ))}
      </ScrollView>
      {projects.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {projects.map((p) => (
            <Chip key={p} label={p} selected={project === p} onPress={() => setProject(project === p ? undefined : p)} />
          ))}
        </ScrollView>
      ) : null}
      <View style={styles.guestsRow}>
        <AppText variant="overline">{t('explore.guestsFilter')}</AppText>
        <Segmented
          items={[{ key: 'any', label: t('explore.anyGuests') }, ...GUEST_OPTIONS.map((g) => ({ key: String(g), label: `${g}+` }))]}
          value={guests ? String(guests) : 'any'}
          onChange={(k) => setGuests(k === 'any' ? undefined : Number(k))}
        />
      </View>
      {units.data ? <AppText variant="secondary">{total === 1 ? t('explore.oneResult') : t('explore.results', { count: total })}</AppText> : null}
    </View>
  );

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.root}>
      <FlatList
        data={items}
        keyExtractor={(u) => u.id}
        ListHeaderComponent={header}
        contentContainerStyle={styles.list}
        ItemSeparatorComponent={() => <View style={{ height: spacing.md }} />}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        renderItem={({ item }) => <UnitCard unit={item} onPress={() => router.push(`/guest/unit/${item.slug}`)} trailing={<SaveButton unit={item} />} />}
        onEndReachedThreshold={0.6}
        onEndReached={() => units.hasNextPage && !units.isFetchingNextPage && units.fetchNextPage()}
        refreshControl={<RefreshControl refreshing={units.isRefetching && !units.isFetchingNextPage} onRefresh={() => void units.refetch()} tintColor={colors.primary} />}
        ListEmptyComponent={
          units.isLoading ? (
            <View style={styles.state} accessibilityLabel={t('common.loading')} accessibilityRole="progressbar">
              <Pulse style={styles.skeleton} />
              <Pulse style={styles.skeleton} />
            </View>
          ) : units.error ? (
            <ErrorState title={t('explore.loadError')} message={(units.error as Error).message} onRetry={() => units.refetch()} />
          ) : (
            <View style={styles.state}>
              <EmptyState icon="search-outline" title={t('explore.emptyTitle')} message={t('explore.emptyBody')} />
              {filtered ? <SecondaryButton title={t('explore.clearFilters')} onPress={clear} /> : null}
            </View>
          )
        }
        ListFooterComponent={units.isFetchingNextPage ? <ActivityIndicator color={colors.primary} style={styles.more} /> : undefined}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.page },
  list: { paddingHorizontal: screenPadding, paddingBottom: spacing.xxxl },
  header: { gap: spacing.sm, paddingTop: spacing.md, paddingBottom: spacing.md },
  chips: { gap: spacing.xs, paddingRight: spacing.lg },
  state: { paddingVertical: spacing.xl, gap: spacing.sm },
  more: { marginVertical: spacing.lg },
  guestsRow: { gap: spacing.xxs },
  skeleton: { height: 300, borderRadius: radii.lg, backgroundColor: colors.surfaceMuted },
});
