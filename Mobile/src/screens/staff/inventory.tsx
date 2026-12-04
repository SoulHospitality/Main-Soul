import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { listPmsUnits, type PmsUnit } from '@/api/endpoints/pms';
import { toApiError } from '@/api/errors';
import { pmsKeys, usePmsUnits, useUnitCounts, useUnitPublish } from '@/api/pms-queries';
import { useSession } from '@/auth/session-store';
import { Chip, Section } from '@/components/guest';
import { PmsCard } from '@/components/pms/kit';
import { PhotoSlider, unitPhotos } from '@/components/pms/photo-slider';
import { AppText, Card, ConfirmationDialog, EmptyState, LoadingIndicator, SearchInput, SecondaryButton, StatusBadge, type Tone } from '@/components/ui';
import { canOpenPage, canPublishUnits } from '@/pms/access';
import { colors, radii, screenPadding, spacing } from '@/theme';
import { Field, label, LoadError, PageGate, SkeletonRows, StackScreen, RowGap } from './shared';

type Unit = PmsUnit & { listing_unpublished?: boolean };

/** Website listing state, from the same fields the web Units page reads. */
export function listingState(u: Unit): { tone: Tone; label: string; published: boolean } {
  if (u.status === 'published') return { tone: 'success', label: 'On the website', published: true };
  if (u.listing_unpublished) return { tone: 'neutral', label: 'Unpublished', published: false };
  return { tone: 'warning', label: label(u.status) || 'Draft', published: false };
}

const OPS_TONE: Record<string, Tone> = { available: 'success', occupied: 'info', needs_cleaning: 'warning', maintenance: 'danger' };

const FILTERS: { key: string | undefined; text: string; count?: 'published' | 'draft' | 'unpublished' }[] = [
  { key: undefined, text: 'All' },
  { key: 'published', text: 'On website', count: 'published' },
  { key: 'draft', text: 'Draft', count: 'draft' },
  { key: 'unpublished', text: 'Unpublished', count: 'unpublished' },
  { key: 'available', text: 'Available' },
  { key: 'occupied', text: 'Occupied' },
  { key: 'maintenance', text: 'Maintenance' },
];

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

export function StaffInventory() {
  return (
    <StackScreen title="Inventory">
      <PageGate pages={['units']} what="Inventory">
        <UnitList />
      </PageGate>
    </StackScreen>
  );
}

function UnitList() {
  const router = useRouter();
  const [status, setStatus] = useState<string | undefined>();
  const [search, setSearch] = useState('');
  const term = useDebounced(search.trim(), 400);
  const units = usePmsUnits({ ...(status ? { status } : {}), ...(term ? { search: term } : {}) });
  const counts = useUnitCounts();
  const items = (units.data ?? []) as Unit[];
  return (
    <FlatList
      data={items}
      keyExtractor={(u) => u.id}
      contentContainerStyle={styles.list}
      keyboardShouldPersistTaps="handled"
      initialNumToRender={4}
      maxToRenderPerBatch={4}
      windowSize={7}
      ItemSeparatorComponent={RowGap}
      refreshControl={
        <RefreshControl
          refreshing={units.isRefetching}
          onRefresh={() => {
            void units.refetch();
            void counts.refetch();
          }}
          tintColor={colors.primary}
        />
      }
      ListHeaderComponent={
        <View style={styles.header}>
          <SearchInput value={search} onChangeText={setSearch} placeholder="Search name, unit number, owner, project" />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            {FILTERS.map((f) => {
              const n = f.count ? counts.data?.[f.count] : f.key ? undefined : counts.data?.total;
              return <Chip key={f.text} label={n != null ? `${f.text} ${n}` : f.text} selected={status === f.key} onPress={() => setStatus(f.key)} />;
            })}
          </ScrollView>
          {units.data ? <AppText variant="secondary">{items.length === 1 ? '1 unit' : `${items.length} units`}</AppText> : null}
        </View>
      }
      ListEmptyComponent={
        units.isLoading ? (
          <SkeletonRows />
        ) : units.error ? (
          <LoadError error={units.error} what="units" onRetry={() => void units.refetch()} />
        ) : (
          <EmptyState icon="business-outline" title="No units" message={term || status ? 'Try another search or filter.' : undefined} />
        )
      }
      renderItem={({ item }) => {
        const listing = listingState(item);
        const name = [item.unit_number, item.title].filter(Boolean).join(' · ') || 'Unit';
        const open = () => router.push(`/staff/inventory/${item.id}`);
        // A card per unit: swipe the photos sideways, tap to open the unit.
        return (
          <PmsCard style={styles.unitCard}>
            <PhotoSlider photos={unitPhotos(item)} onPress={open} label={name} />
            <Pressable accessibilityRole="button" accessibilityLabel={`Open ${name}`} onPress={open} style={styles.unitText}>
              <View style={styles.unitTitleRow}>
                <AppText variant="bodyStrong" numberOfLines={1} style={styles.flex}>
                  {name}
                </AppText>
                <StatusBadge tone={listing.tone} label={listing.label} />
              </View>
              <AppText variant="secondary" numberOfLines={1}>
                {[item.project || item.compound, item.area, item.beds != null ? `${item.beds} BR` : null].filter(Boolean).join(' · ')}
              </AppText>
            </Pressable>
          </PmsCard>
        );
      }}
    />
  );
}

/** A unit from any loaded list, else from the full list (the PMS has no single-unit endpoint). */
function useUnit(id: string) {
  const qc = useQueryClient();
  const cached = qc
    .getQueriesData<Unit[]>({ queryKey: ['pms', 'units'] })
    .flatMap(([, d]) => (Array.isArray(d) ? d : []))
    .find((u) => u.id === id);
  const enabled = useSession((s) => canOpenPage(s.staffUser, 'units'));
  const all = useQuery({ queryKey: pmsKeys.units({}), queryFn: () => listPmsUnits({}), enabled: enabled && !cached });
  return { unit: cached ?? (all.data as Unit[] | undefined)?.find((u) => u.id === id), query: all };
}

export function StaffUnit() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <StackScreen title="Unit">
      <PageGate pages={['units']} what="Inventory">
        <UnitDetail id={String(id)} />
      </PageGate>
    </StackScreen>
  );
}

function UnitDetail({ id }: { id: string }) {
  const user = useSession((s) => s.staffUser);
  const { unit, query } = useUnit(id);
  const publish = useUnitPublish();
  const [confirm, setConfirm] = useState<null | boolean>(null);
  const [missing, setMissing] = useState<string[] | null>(null);

  if (!unit) {
    if (query.error) return <LoadError error={query.error} what="this unit" onRetry={() => void query.refetch()} />;
    if (query.isLoading || query.isFetching) return <LoadingIndicator label="Loading unit" />;
    return <EmptyState icon="help-circle-outline" title="Unit not found" />;
  }
  const listing = listingState(unit);
  const canPublish = canPublishUnits(user);
  const photo = unit.cover_url || unit.photo_urls?.[0];

  const run = () => {
    if (confirm === null || publish.isPending) return;
    publish.mutate(
      { id: unit.id, published: confirm },
      {
        onSuccess: (res) => {
          setConfirm(null);
          const lc = res.listing_completeness;
          setMissing(lc && !lc.complete ? lc.missing : null);
        },
      },
    );
  };

  return (
    <ScrollView contentContainerStyle={styles.detail}>
      {photo ? <Image source={{ uri: photo }} style={styles.photo} contentFit="cover" accessibilityIgnoresInvertColors /> : null}
      <AppText variant="title" selectable>
        {[unit.unit_number, unit.title].filter(Boolean).join(' · ') || 'Unit'}
      </AppText>
      <View style={styles.badges}>
        <StatusBadge tone={listing.tone} label={listing.label} />
        {unit.ops_status ? <StatusBadge tone={OPS_TONE[unit.ops_status] ?? 'neutral'} label={label(unit.ops_status)} /> : null}
        {unit.listing_type ? <StatusBadge tone="neutral" label={unit.listing_type === 'long_term' ? 'Long term' : 'Short stay'} /> : null}
      </View>
      <Card>
        <Field name="Project" value={unit.project || unit.compound} />
        <Field name="Area" value={unit.area} />
        <Field name="Type" value={label(unit.property_type)} />
        <Field name="Bedrooms" value={unit.beds} />
        <Field name="Bathrooms" value={unit.baths} />
        <Field name="Guests" value={unit.guests} />
        <Field name="Size" value={unit.size_m2 ? `${unit.size_m2} m²` : null} />
        <Field name="Floor" value={unit.floor} />
        <Field name="View" value={unit.view} />
        <Field name="Minimum stay" value={unit.min_nights ? `${unit.min_nights} nights` : null} />
        <Field name="Owner" value={unit.owner_name} />
      </Card>
      {unit.amenities?.length ? (
        <Section title="Amenities">
          <View style={styles.badges}>
            {unit.amenities.map((a) => (
              <StatusBadge key={a} tone="neutral" label={a} />
            ))}
          </View>
        </Section>
      ) : null}
      {missing?.length ? (
        <Card>
          <AppText variant="bodyStrong">Not on the website yet</AppText>
          <AppText variant="secondary">The listing still needs: {missing.map(label).join(', ')}. Complete it on the website PMS.</AppText>
        </Card>
      ) : null}
      {publish.error ? (
        <AppText variant="secondary" style={styles.error} accessibilityRole="alert">
          {toApiError(publish.error).message}
        </AppText>
      ) : null}
      {canPublish ? (
        <SecondaryButton
          title={listing.published ? 'Take off the website' : 'Publish on the website'}
          icon={listing.published ? 'eye-off-outline' : 'globe-outline'}
          loading={publish.isPending}
          onPress={() => setConfirm(!listing.published)}
        />
      ) : null}
      <AppText variant="caption">Prices, photos and unit details are edited on the website PMS.</AppText>
      <ConfirmationDialog
        visible={confirm !== null}
        title={confirm ? 'Publish this unit?' : 'Take this unit off the website?'}
        message={
          confirm
            ? 'Guests will be able to find and book it on the website and partner channels once the listing is complete.'
            : "Guests won't see it on the website or partner channels. Existing bookings are not affected."
        }
        confirmLabel={confirm ? 'Publish' : 'Unpublish'}
        destructive={confirm === false}
        busy={publish.isPending}
        onConfirm={run}
        onCancel={() => setConfirm(null)}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  list: { paddingHorizontal: screenPadding, paddingBottom: spacing.xxxl },
  header: { gap: spacing.sm, paddingTop: spacing.sm, paddingBottom: spacing.md },
  flex: { flex: 1 },
  unitCard: { padding: spacing.sm, gap: spacing.sm },
  unitText: { gap: 2, paddingHorizontal: spacing.xxs },
  unitTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  chips: { gap: spacing.xs, paddingRight: spacing.lg },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  detail: { padding: screenPadding, gap: spacing.md, paddingBottom: spacing.xxxl },
  photo: { width: '100%', aspectRatio: 16 / 10, borderRadius: radii.lg, backgroundColor: colors.surfaceMuted },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xxs },
  error: { color: colors.danger },
});
