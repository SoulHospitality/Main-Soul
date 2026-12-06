import { useQuery } from '@tanstack/react-query';
import { useRouter, type Href } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput as RNTextInput, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native';
import { api } from '@/api/client';
import { useSession } from '@/auth/session-store';
import { addDays, todayInCairo } from '@/booking/stay';
import { PmsButton, PmsChip } from '@/components/pms/kit';
import { AppText, Icon, Modal, TextInput } from '@/components/ui';
import { canOpenPage } from '@/pms/access';
import { activeFilterCount, EMPTY_FILTERS, filterScheduleUnits, STAY_KINDS, type ScheduleFilters } from '@/pms/schedule-filters';
import { colors, fonts, radii, spacing } from '@/theme';
import { LoadError, PageGate, SkeletonRows, StackScreen } from './shared';

export interface ScheduleUnit {
  id: string;
  title?: string | null;
  unit_number?: string | null;
  project?: string | null;
  compound?: string | null;
  beds?: number | null;
}
export interface ScheduleStay {
  id: number;
  unit_id: string;
  guest_name?: string | null;
  check_in: string;
  check_out: string;
  status?: string | null;
  source?: string;
  in_scope?: boolean;
  is_hold?: number | boolean | null;
  is_owner_reservation?: boolean | null;
  nights?: number | null;
}
interface ScheduleData {
  units: ScheduleUnit[];
  reservations: ScheduleStay[];
}

const DAYS = 42; // six weeks on screen at a time, scrolled sideways
const ROW_H = 56;
const HEAD_H = 52;
const DOW = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A night's price as it fits in a day column: 5,200 or 12.5k. */
export const shortPrice = (n: number) => (n >= 10_000 ? `${(Math.round(n / 100) / 10).toLocaleString('en-US')}k` : Math.round(n).toLocaleString('en-US'));

const dayIndex = (from: string, iso: string) => Math.round((Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const parts = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return { dow: d.getUTCDay(), day: d.getUTCDate(), month: d.getUTCMonth(), year: d.getUTCFullYear() };
};

/** Bar colours by kind of stay (same meaning as the website PMS schedule legend). */
function tone(s: ScheduleStay): { bg: string; fg: string; border?: string } {
  if (s.is_owner_reservation) return { bg: colors.neutralTint, fg: colors.neutral };
  if (s.is_hold || s.status === 'pending' || s.status === 'held') return { bg: colors.warningTint, fg: colors.warning, border: colors.warning };
  if (s.source === 'website') return { bg: colors.infoTint, fg: colors.primary, border: colors.primary };
  return { bg: colors.primary, fg: colors.onPrimary };
}

export function StaffSchedule() {
  return (
    <StackScreen title="Schedule">
      <PageGate pages={['schedule']} what="the schedule">
        <Timeline />
      </PageGate>
    </StackScreen>
  );
}

/**
 * Multi-calendar (Airbnb-style): homes down the side, days across, each stay a bar from the middle of its check-in
 * day to the middle of its check-out day, so back-to-back stays sit side by side on the changeover day. The unit
 * column stays put while the days scroll; in landscape more days fit on screen.
 */
function Timeline() {
  const router = useRouter();
  const user = useSession((s) => s.staffUser);
  const { width, height } = useWindowDimensions();
  const landscape = width > height;
  const today = todayInCairo();
  const [from, setFrom] = useState(() => addDays(today, -3));
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<ScheduleFilters>(EMPTY_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterCount = activeFilterCount(filters);
  const to = addDays(from, DAYS);
  const colW = landscape ? 64 : 52;
  const sideW = landscape ? 170 : 112;
  const headRef = useRef<ScrollViewInstance>(null);
  const bodyRef = useRef<ScrollViewInstance>(null);

  const q = useQuery({
    queryKey: ['pms', 'schedule', from, to],
    queryFn: async () => (await api.get<ScheduleData>('/pms/reservations/schedule', { params: { from, to } })).data,
    enabled: canOpenPage(user, 'schedule'),
    placeholderData: (prev) => prev,
  });
  // Nightly prices (the website schedule's price cells), shown on nights that are still free.
  const prices = useQuery({
    queryKey: ['pms', 'daily-prices', from, to],
    queryFn: async () => (await api.get<{ unit_id: string; date: string; price: number | string }[]>('/pms/daily-prices', { params: { from_date: from, to_date: to } })).data ?? [],
    enabled: canOpenPage(user, 'schedule'),
    placeholderData: (prev) => prev,
  });
  const priceOf = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of prices.data ?? []) if (Number(r.price) > 0) m.set(`${r.unit_id}|${r.date.slice(0, 10)}`, Number(r.price));
    return m;
  }, [prices.data]);

  // Blocked nights (owner / manual blocks) only matter for "Available only", so they load just then.
  const blocks = useQuery({
    queryKey: ['pms', 'calendar-blocks', from, to],
    queryFn: async () => (await api.get<{ unit_id: string; date: string }[]>('/pms/calendar-blocks', { params: { from, to } })).data ?? [],
    enabled: filters.availableOnly && canOpenPage(user, 'schedule'),
    placeholderData: (prev) => prev,
  });
  const blocked = useMemo(() => new Set((blocks.data ?? []).map((b) => `${b.unit_id}|${String(b.date).slice(0, 10)}`)), [blocks.data]);
  const projects = useMemo(() => [...new Set((q.data?.units ?? []).map((u) => (u.project || u.compound || '').trim()).filter(Boolean))].sort(), [q.data]);

  const term = search.trim().toLowerCase();
  const rows = useMemo(() => {
    const stays = (q.data?.reservations ?? []).filter((r) => r.status !== 'cancelled');
    const searched = (q.data?.units ?? []).filter((u) => !term || [u.unit_number, u.title, u.project, u.compound].join(' ').toLowerCase().includes(term) || stays.some((s) => s.unit_id === u.id && String(s.guest_name ?? '').toLowerCase().includes(term)));
    const shown = filterScheduleUnits(searched, stays, filters, { from, to, today, tomorrow: addDays(today, 1), prices: priceOf, blocked });
    return shown.map((u) => ({ u, stays: stays.filter((s) => s.unit_id === u.id) }));
  }, [q.data, term, filters, from, to, today, priceOf, blocked]);

  const days = Array.from({ length: DAYS }, (_, i) => addDays(from, i));
  const todayAt = dayIndex(from, today);
  const gridW = DAYS * colW;
  const syncHead = (e: NativeSyntheticEvent<NativeScrollEvent>) => headRef.current?.scrollTo({ x: e.nativeEvent.contentOffset.x, animated: false });
  const goToday = () => {
    setFrom(addDays(today, -3));
    bodyRef.current?.scrollTo({ x: 0, animated: true });
  };
  const month = parts(addDays(from, 3));

  const open = (s: ScheduleStay) => {
    if (s.source === 'pms' && s.in_scope !== false && canOpenPage(user, 'reservations')) router.push(`/staff/bookings/${s.id}`);
  };
  const create = (u: ScheduleUnit, date: string) => {
    if (canOpenPage(user, 'reservations')) router.push(`/staff/bookings/new?unit=${encodeURIComponent(u.id)}&checkin=${date}` as Href);
  };

  return (
    <View style={styles.root}>
      <View style={styles.toolbar}>
        <View style={styles.search}>
          <Icon name="search" size={16} color={colors.textSecondary} />
          <RNTextInput value={search} onChangeText={setSearch} placeholder="Unit, project or guest" placeholderTextColor={colors.placeholder} style={styles.searchInput} accessibilityLabel="Search the schedule" />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={filterCount ? `Filters, ${filterCount} on` : 'Filters'}
          onPress={() => setFiltersOpen(true)}
          style={[styles.filterBtn, filterCount ? styles.filterBtnOn : null]}
        >
          <Icon name="options-outline" size={18} color={filterCount ? colors.onPrimary : colors.primary} />
          {filterCount ? <AppText variant="caption" style={styles.filterCount}>{String(filterCount)}</AppText> : null}
        </Pressable>
        <View style={styles.nav}>
          <Pressable accessibilityRole="button" accessibilityLabel="Earlier" onPress={() => setFrom(addDays(from, -28))} style={styles.navBtn}>
            <Icon name="chevron-back" size={18} color={colors.primary} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Today" onPress={goToday} style={styles.todayBtn}>
            <AppText variant="label" style={styles.todayText}>{`${MONTHS[month.month]} ${month.year}`}</AppText>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Later" onPress={() => setFrom(addDays(from, 28))} style={styles.navBtn}>
            <Icon name="chevron-forward" size={18} color={colors.primary} />
          </Pressable>
        </View>
      </View>

      {/* Day header: scrolls with the grid, stays on top. */}
      <View style={styles.headRow}>
        <View style={[styles.corner, { width: sideW }]}>
          <AppText variant="index">{`${rows.length} homes`}</AppText>
        </View>
        <ScrollView ref={headRef} horizontal scrollEnabled={false} showsHorizontalScrollIndicator={false}>
          <View style={{ flexDirection: 'row', width: gridW }}>
            {days.map((d, i) => {
              const p = parts(d);
              const isToday = i === todayAt;
              return (
                <View key={d} style={[styles.headCell, { width: colW }, p.dow === 5 || p.dow === 6 ? styles.weekend : null]}>
                  <AppText variant="caption" style={[styles.dow, isToday && styles.todayInk]}>
                    {p.day === 1 ? MONTHS[p.month] : DOW[p.dow]}
                  </AppText>
                  <View style={[styles.dayNum, isToday && styles.dayNumToday]}>
                    <AppText variant="label" style={[styles.dayText, isToday && { color: colors.onPrimary }]}>
                      {String(p.day)}
                    </AppText>
                  </View>
                </View>
              );
            })}
          </View>
        </ScrollView>
      </View>

      <Modal visible={filtersOpen} title="Filter the schedule" onClose={() => setFiltersOpen(false)}>
        <ScrollView style={styles.sheet} contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
          <AppText variant="index">Stays</AppText>
          <View style={styles.chips}>
            {STAY_KINDS.map((k) => (
              <PmsChip key={k.key || 'all'} label={k.label} selected={filters.kind === k.key} onPress={() => setFilters((f) => ({ ...f, kind: k.key }))} />
            ))}
          </View>
          <View style={styles.chips}>
            <PmsChip icon="checkmark-circle-outline" label="Available only" selected={filters.availableOnly} onPress={() => setFilters((f) => ({ ...f, availableOnly: !f.availableOnly }))} />
          </View>
          {projects.length > 1 ? (
            <>
              <AppText variant="index">Project</AppText>
              <View style={styles.chips}>
                <PmsChip label="All" selected={!filters.project} onPress={() => setFilters((f) => ({ ...f, project: '' }))} />
                {projects.map((p) => (
                  <PmsChip key={p} label={p} selected={filters.project === p} onPress={() => setFilters((f) => ({ ...f, project: p }))} />
                ))}
              </View>
            </>
          ) : null}
          <AppText variant="index">Bedrooms</AppText>
          <View style={styles.chips}>
            {['', '1', '2', '3', '4', '5'].map((b) => (
              <PmsChip key={b || 'any'} label={b === '' ? 'Any' : b === '5' ? '5+' : b} selected={filters.bedrooms === b} onPress={() => setFilters((f) => ({ ...f, bedrooms: b }))} />
            ))}
          </View>
          <AppText variant="index">Price per night (EGP)</AppText>
          <View style={styles.priceRow}>
            <View style={styles.flex}>
              <TextInput label="From" value={filters.priceMin} onChangeText={(v) => setFilters((f) => ({ ...f, priceMin: v.replace(/[^\d]/g, '') }))} keyboardType="number-pad" placeholder="Any" />
            </View>
            <View style={styles.flex}>
              <TextInput label="To" value={filters.priceMax} onChangeText={(v) => setFilters((f) => ({ ...f, priceMax: v.replace(/[^\d]/g, '') }))} keyboardType="number-pad" placeholder="Any" />
            </View>
          </View>
          <View style={styles.sheetActions}>
            <PmsButton variant="secondary" title="Clear" onPress={() => setFilters(EMPTY_FILTERS)} disabled={!filterCount} style={styles.flex} />
            <PmsButton title={`Show ${rows.length} homes`} onPress={() => setFiltersOpen(false)} style={styles.flex} />
          </View>
        </ScrollView>
      </Modal>

      {q.isLoading ? (
        <SkeletonRows />
      ) : q.error && !q.data ? (
        <LoadError error={q.error} what="the schedule" onRetry={() => void q.refetch()} />
      ) : (
        <ScrollView style={styles.flex} contentContainerStyle={{ paddingBottom: spacing.xxl }}>
          <View style={styles.body}>
            {/* Unit names: fixed on the left. */}
            <View style={{ width: sideW }}>
              {rows.map(({ u }) => (
                <View key={u.id} style={[styles.side, { height: ROW_H }]}>
                  <AppText variant="label" numberOfLines={1} style={styles.unit}>
                    {u.unit_number || u.title || 'Unit'}
                  </AppText>
                  <AppText variant="caption" numberOfLines={1}>
                    {u.project || u.compound || ''}
                  </AppText>
                </View>
              ))}
            </View>
            <ScrollView ref={bodyRef} horizontal showsHorizontalScrollIndicator={false} onScroll={syncHead} scrollEventThrottle={16} style={styles.flex}>
              <View style={{ width: gridW, height: rows.length * ROW_H }}>
                {/* Day columns: weekends shaded, today outlined. */}
                {days.map((d, i) => {
                  const p = parts(d);
                  return (
                    <View
                      key={d}
                      pointerEvents="none"
                      style={[styles.col, { left: i * colW, width: colW }, p.dow === 5 || p.dow === 6 ? styles.weekend : null, i === todayAt ? styles.todayCol : null]}
                    />
                  );
                })}
                {rows.map(({ u, stays }, r) => (
                  <View key={u.id} style={[styles.row, { top: r * ROW_H, height: ROW_H, width: gridW }]}>
                    {/* Tap an empty day to start a reservation there. */}
                    <Pressable accessibilityLabel={`New reservation in ${u.unit_number || u.title}`} onPress={(e) => create(u, addDays(from, Math.floor(e.nativeEvent.locationX / colW)))} style={StyleSheet.absoluteFill} />
                    {days.map((d, i) => {
                      const price = priceOf.get(`${u.id}|${d}`);
                      if (!price || stays.some((s) => s.check_in.slice(0, 10) <= d && d < s.check_out.slice(0, 10))) return null;
                      return (
                        <View key={d} pointerEvents="none" style={[styles.priceCell, { left: i * colW, width: colW }]}>
                          <AppText variant="caption" numberOfLines={1} style={[styles.price, d < today && styles.pricePast]}>
                            {shortPrice(price)}
                          </AppText>
                        </View>
                      );
                    })}
                    {stays.map((s) => {
                      const start = dayIndex(from, s.check_in);
                      const end = dayIndex(from, s.check_out);
                      if (end <= 0 || start >= DAYS) return null;
                      const left = Math.max(0, start * colW + colW / 2);
                      const right = Math.min(gridW, end * colW + colW / 2 - 3);
                      const t = tone(s);
                      const nights = Math.max(1, dayIndex(s.check_in.slice(0, 10), s.check_out));
                      return (
                        <Pressable
                          key={`${s.source}-${s.id}`}
                          accessibilityRole="button"
                          accessibilityLabel={`${s.guest_name || 'Guest'}, ${s.check_in.slice(0, 10)} to ${s.check_out.slice(0, 10)}`}
                          onPress={() => open(s)}
                          style={[styles.bar, { left, width: Math.max(18, right - left), backgroundColor: t.bg, borderColor: t.border ?? t.bg }]}
                        >
                          <AppText variant="caption" numberOfLines={1} style={[styles.barText, { color: t.fg }]}>
                            {`${s.guest_name || 'Guest'} · ${nights}n`}
                          </AppText>
                        </Pressable>
                      );
                    })}
                  </View>
                ))}
              </View>
            </ScrollView>
          </View>
          <View style={styles.legend}>
            {[
              ['Confirmed', colors.primary, colors.primary],
              ['Website', colors.infoTint, colors.primary],
              ['Hold / pending', colors.warningTint, colors.warning],
              ['Owner', colors.neutralTint, colors.neutralTint],
            ].map(([label, bg, border]) => (
              <View key={label} style={styles.legendItem}>
                <View style={[styles.swatch, { backgroundColor: bg, borderColor: border }]} />
                <AppText variant="caption">{label}</AppText>
              </View>
            ))}
            <AppText variant="caption">Free nights show the price per night (EGP).</AppText>
          </View>
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
  flex: { flex: 1 },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, backgroundColor: colors.page },
  search: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: 40, borderRadius: radii.full, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.sm },
  searchInput: { flex: 1, fontFamily: fonts.regular, fontSize: 14, color: colors.text, paddingVertical: 6 },
  filterBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 38, minWidth: 38, paddingHorizontal: 10, borderRadius: radii.full, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, justifyContent: 'center' },
  filterBtnOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  filterCount: { color: colors.onPrimary, fontFamily: fonts.semibold },
  sheet: { maxHeight: 560 },
  sheetBody: { gap: spacing.sm, paddingBottom: spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  priceRow: { flexDirection: 'row', gap: spacing.sm },
  sheetActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  nav: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  navBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  todayBtn: { paddingHorizontal: spacing.sm, minHeight: 36, justifyContent: 'center', borderRadius: radii.full, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  todayText: { color: colors.primary, fontFamily: fonts.semibold, fontSize: 13 },
  headRow: { flexDirection: 'row', height: HEAD_H, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderStrong, backgroundColor: colors.surface },
  corner: { justifyContent: 'center', paddingHorizontal: spacing.sm, borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: colors.borderStrong },
  headCell: { alignItems: 'center', justifyContent: 'center', gap: 2 },
  dow: { fontSize: 11, lineHeight: 13 },
  dayNum: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  dayNumToday: { backgroundColor: colors.primary },
  dayText: { fontSize: 14, color: colors.text },
  todayInk: { color: colors.primary, fontFamily: fonts.semibold },
  weekend: { backgroundColor: colors.page },
  body: { flexDirection: 'row' },
  side: { justifyContent: 'center', paddingHorizontal: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line, borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: colors.borderStrong, backgroundColor: colors.surface },
  unit: { color: colors.primary, fontFamily: fonts.semibold, fontSize: 14 },
  col: { position: 'absolute', top: 0, bottom: 0, borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: colors.line },
  todayCol: { borderLeftWidth: 2, borderLeftColor: colors.primary },
  row: { position: 'absolute', left: 0, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  bar: { position: 'absolute', top: 10, bottom: 10, borderRadius: radii.full, borderWidth: 1, justifyContent: 'center', paddingHorizontal: 10 },
  barText: { fontFamily: fonts.semibold, fontSize: 12 },
  priceCell: { position: 'absolute', top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  price: { fontSize: 11, color: colors.textSecondary, fontVariant: ['tabular-nums'] },
  pricePast: { opacity: 0.45 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, padding: spacing.md },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 18, height: 10, borderRadius: 5, borderWidth: 1 },
});
