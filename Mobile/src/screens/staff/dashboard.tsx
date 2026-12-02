import { useRouter, type Href } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { StayRow } from '@/api/endpoints/pms';
import { useDashboardStats, useInboxBadge, useReservations } from '@/api/pms-queries';
import { useSession } from '@/auth/session-store';
import { todayInCairo } from '@/booking/stay';
import { PressScale } from '@/components/motion';
import { AppText, Avatar, Icon, StatusBadge, type IconName } from '@/components/ui';
import { canOpenPage, canSeeDashboardStats, visibleModules, type ModuleKey } from '@/pms/access';
import { useSocketStatus } from '@/realtime/socket';
import { colors, radii, screenPadding, shadows, sizes, spacing } from '@/theme';
import { LoadError, money, SkeletonRows } from './shared';

const ROLE_LABELS: Record<string, string> = {
  admin: 'CEO',
  reservations: 'Reservations',
  reservations_web: 'Website reservations',
  reservations_manual: 'Reservations',
  reservations_manager: 'Reservations manager',
  operations: 'Operations',
  operations_supervisor: 'Operations manager',
  hr: 'HR',
  hr_supervisor: 'HR manager',
  finance: 'Finance',
  finance_manager: 'Finance manager',
  owners_relations: 'Owner experience',
  resale: 'Resale',
  resale_manager: 'Resale manager',
  unit_acquisition_agent: 'Unit acquisition',
  unit_acquisition_manager: 'Unit acquisition manager',
  marketing_pr: 'Marketing & PR',
  web_developer: 'Web developer',
};

const MODULE_ROUTES: Partial<Record<ModuleKey, Href>> = {
  inbox: '/staff/inbox',
  bookings: '/staff/bookings',
  operations: '/staff/operations',
  crm: '/staff/section/crm',
  inventory: '/staff/section/inventory',
  promo_codes: '/staff/promo',
  hr: '/staff/hr',
};

/** EGP 1,284,000 → "EGP 1.28M" so dashboard figures fit; the full amount stays in the accessibility label. */
function compactMoney(n: number) {
  const v = Number(n) || 0;
  if (Math.abs(v) >= 1e6) return `EGP ${Number((v / 1e6).toFixed(2))}M`;
  if (Math.abs(v) >= 1e4) return `EGP ${Math.round(v / 1e3)}K`;
  return money(v);
}

function greeting(hour = new Date().getHours()) {
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
}

const LIVE: Record<ReturnType<typeof useSocketStatus>, { color: string; text: string }> = {
  live: { color: '#5fd39a', text: 'Live' },
  connecting: { color: colors.onBandSoft, text: 'Connecting' },
  offline: { color: '#f5b65c', text: 'Reconnecting' },
  failed: { color: '#ff8a80', text: 'Offline' },
};

/**
 * Every staff member's home. The full dashboard (KPIs, arrivals, departures, units at risk) only for people with
 * the Dashboard page; others get today's arrivals and departures from their own reservations and their inbox.
 * Money appears only when the server sends it (finance roles).
 */
export function StaffDashboard() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { staffUser, offline } = useSession();
  const live = LIVE[useSocketStatus()];
  const full = canSeeDashboardStats(staffUser);
  const seesReservations = canOpenPage(staffUser, 'reservations');
  const seesInbox = canOpenPage(staffUser, 'inbox');
  const stats = useDashboardStats();
  const reservations = useReservations(!full);
  const badge = useInboxBadge();
  const [today_, setTab] = useState<'arriving' | 'leaving'>('arriving');
  const name = staffUser?.full_name || staffUser?.username || 'there';
  const today = todayInCairo();
  const dateLine = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Cairo' }).format(new Date());

  // Without the dashboard page: today's arrivals/departures from the person's own (server-scoped) list.
  const own = useMemo(() => {
    if (full || !reservations.data) return null;
    const live_ = reservations.data.filter((r) => r.status !== 'cancelled');
    const toRow = (r: (typeof live_)[number]): StayRow => ({ id: r.id, guest_name: r.guest_name, unit_name: r.unit_name ?? 'Unit', project: r.project ?? '' });
    return {
      arrivals: live_.filter((r) => String(r.check_in).slice(0, 10) === today).map(toRow),
      departures: live_.filter((r) => String(r.check_out).slice(0, 10) === today).map(toRow),
    };
  }, [full, reservations.data, today]);

  const refreshing = stats.isRefetching || reservations.isRefetching || badge.isRefetching;
  const refresh = () => {
    if (full) void stats.refetch();
    else if (seesReservations) void reservations.refetch();
    if (seesInbox) void badge.refetch();
  };
  const openBooking = seesReservations ? (id: number) => router.push(`/staff/bookings/${id}`) : undefined;
  const shortcuts = visibleModules(staffUser).filter((m) => m.key !== 'dashboard' && MODULE_ROUTES[m.key]);
  const s = stats.data;

  const arrivals = full ? s?.calendar.checkinsToday : own?.arrivals;
  const departures = full ? s?.calendar.checkoutsToday : own?.departures;
  const loadingDay = full ? !s && !stats.error : seesReservations && !own && !reservations.error;
  const dayError = full ? (!s ? stats.error : null) : !own ? reservations.error : null;

  const tiles: { icon: IconName; label: string; value: string | number; tone?: 'warning'; onPress?: () => void }[] = [];
  if (full && s) {
    tiles.push({ icon: 'log-in-outline', label: 'Arrivals today', value: s.calendar.checkinsCount });
    tiles.push({ icon: 'log-out-outline', label: 'Departures today', value: s.calendar.checkoutsCount });
    tiles.push({ icon: 'pie-chart-outline', label: 'Occupancy this month', value: `${s.kpis.occupancy_rate_pct}%` });
    tiles.push({ icon: 'calendar-outline', label: 'Arrivals next 7 days', value: s.calendar.upcomingCheckins });
  } else if (own) {
    tiles.push({ icon: 'log-in-outline', label: 'Your arrivals today', value: own.arrivals.length });
    tiles.push({ icon: 'log-out-outline', label: 'Your departures today', value: own.departures.length });
  }
  if (seesInbox) {
    tiles.push({
      icon: 'chatbubbles-outline',
      label: 'Chats waiting for a reply',
      value: badge.data ?? (badge.isLoading ? '…' : '—'),
      tone: badge.data ? 'warning' : undefined,
      onPress: () => router.navigate('/staff/inbox'),
    });
  }

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.onBand} progressViewOffset={insets.top} />}
    >
      {/* The navy band: who you are, what day it is, and whether live updates are on. */}
      <View style={[styles.band, { paddingTop: insets.top + spacing.md }]}>
        <View style={styles.bandRow}>
          <Avatar name={name} />
          <View style={styles.flex}>
            <AppText variant="caption" style={styles.onBandSoft}>
              {dateLine}
            </AppText>
            <AppText variant="heading" numberOfLines={1} style={styles.onBand} accessibilityRole="header">
              {greeting()}, {name.split(' ')[0]}
            </AppText>
            <AppText variant="caption" style={styles.onBandSoft}>
              {ROLE_LABELS[staffUser?.role ?? ''] ?? staffUser?.role}
            </AppText>
          </View>
          <View style={styles.livePill} accessibilityLabel={`Live updates: ${live.text}`}>
            <View style={[styles.liveDot, { backgroundColor: live.color }]} />
            <AppText variant="caption" style={styles.onBand}>
              {live.text}
            </AppText>
          </View>
        </View>
        {offline ? (
          <View style={styles.offline}>
            <StatusBadge tone="warning" label="Offline: showing your last session" />
          </View>
        ) : null}
      </View>

      <View style={styles.body}>
        {tiles.length ? (
          <View style={styles.grid}>
            {tiles
              .filter((t) => !t.onPress)
              .map((t) => (
                <Tile key={t.label} {...t} />
              ))}
            {/* Chats waiting: a slim banner across the width, because it leads somewhere. */}
            {tiles
              .filter((t) => t.onPress)
              .map((t) => (
                <PressScale key={t.label} accessibilityRole="button" accessibilityLabel={`${t.label}: ${t.value}`} onPress={t.onPress} style={styles.banner}>
                  <View style={[styles.tileIcon, { backgroundColor: t.tone === 'warning' ? colors.warningTint : colors.surfaceSelected, marginBottom: 0 }]}>
                    <Icon name={t.icon} size={sizes.iconSm} color={t.tone === 'warning' ? colors.warning : colors.primary} />
                  </View>
                  <AppText variant="bodyStrong" style={styles.flex}>
                    {t.label}
                  </AppText>
                  <AppText variant="heading" style={t.tone === 'warning' ? { color: colors.warning } : undefined}>
                    {t.value}
                  </AppText>
                  <Icon name="chevron-forward" size={16} color={colors.placeholder} />
                </PressScale>
              ))}
          </View>
        ) : loadingDay ? (
          <SkeletonRows count={2} />
        ) : null}

        {full && s?.kpis.units_not_ready_today ? (
          <Pressable
            accessibilityRole="summary"
            accessibilityLabel={`Units not ready for today's guests: ${s.kpis.units_not_ready_today}`}
            style={styles.alert}
          >
            <Icon name="alert-circle" color={colors.danger} />
            <View style={styles.flex}>
              <AppText variant="bodyStrong" style={{ color: colors.danger }}>
                {s.kpis.units_not_ready_today === 1 ? '1 unit not ready' : `${s.kpis.units_not_ready_today} units not ready`}
              </AppText>
              <AppText variant="meta">Guests arrive today and cleaning isn’t finished.</AppText>
            </View>
          </Pressable>
        ) : null}

        {full && s?.finance ? (
          <View style={styles.moneyCard}>
            <AppText variant="overline">This month</AppText>
            <View style={styles.moneyRow}>
              <View style={styles.flex} accessible accessibilityLabel={`Revenue this month: ${money(s.finance.monthRevenue)}`}>
                <AppText variant="stat">{compactMoney(s.finance.monthRevenue)}</AppText>
                <AppText variant="meta">Revenue</AppText>
              </View>
              <View style={styles.moneyDivider} />
              <View style={styles.flex} accessible accessibilityLabel={`Still to collect: ${money(s.finance.pendingPayments)}`}>
                <AppText variant="stat" style={{ color: colors.warning }}>
                  {compactMoney(s.finance.pendingPayments)}
                </AppText>
                <AppText variant="meta">Still to collect</AppText>
              </View>
            </View>
          </View>
        ) : null}

        {full || seesReservations ? (
          <View style={styles.section}>
            <View style={styles.sectionHead}>
              <AppText variant="heading">Today</AppText>
              <View style={styles.segment} accessibilityRole="tablist">
                {(
                  [
                    ['arriving', `Arriving${arrivals ? ` ${arrivals.length}` : ''}`],
                    ['leaving', `Leaving${departures ? ` ${departures.length}` : ''}`],
                  ] as const
                ).map(([key, text]) => (
                  <Pressable
                    key={key}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: today_ === key }}
                    onPress={() => setTab(key)}
                    hitSlop={{ top: 6, bottom: 6 }}
                    style={[styles.segmentItem, today_ === key && styles.segmentOn]}
                  >
                    <AppText variant="caption" style={today_ === key ? styles.segmentTextOn : undefined}>
                      {text}
                    </AppText>
                  </Pressable>
                ))}
              </View>
            </View>
            {dayError ? (
              <LoadError error={dayError} what={full ? 'the dashboard' : 'your reservations'} onRetry={() => (full ? void stats.refetch() : void reservations.refetch())} />
            ) : loadingDay ? (
              <SkeletonRows count={2} />
            ) : (
              <StayList rows={(today_ === 'arriving' ? arrivals : departures) ?? []} onOpen={openBooking} empty={today_ === 'arriving' ? 'No arrivals today.' : 'No departures today.'} kind={today_} />
            )}
          </View>
        ) : null}

        {full && s?.unitsAtRisk.length ? (
          <View style={styles.section}>
            <AppText variant="heading">Not ready yet</AppText>
            <StayList rows={s.unitsAtRisk} onOpen={openBooking} empty="" kind="arriving" />
          </View>
        ) : null}

        {shortcuts.length ? (
          <View style={styles.section}>
            <AppText variant="heading">Go to</AppText>
            <View style={styles.shortcuts}>
              {shortcuts.map((m) => (
                <PressScale key={m.key} accessibilityRole="button" accessibilityLabel={m.label} onPress={() => router.navigate(MODULE_ROUTES[m.key]!)} style={styles.shortcut}>
                  <View style={styles.shortcutIcon}>
                    <Icon name={m.icon} color={colors.primary} />
                  </View>
                  <AppText variant="caption" numberOfLines={2} style={styles.shortcutText}>
                    {m.label}
                  </AppText>
                </PressScale>
              ))}
            </View>
          </View>
        ) : null}
      </View>
    </ScrollView>
  );
}

function Tile({ icon, label, value, tone, onPress }: { icon: IconName; label: string; value: string | number; tone?: 'warning'; onPress?: () => void }) {
  const accent = tone === 'warning' ? colors.warning : colors.primary;
  const body = (
    <>
      <View style={[styles.tileIcon, { backgroundColor: tone === 'warning' ? colors.warningTint : colors.surfaceSelected }]}>
        <Icon name={icon} size={sizes.iconSm} color={accent} />
      </View>
      <AppText variant="stat" style={tone === 'warning' ? { color: colors.warning } : undefined}>
        {value}
      </AppText>
      <AppText variant="meta" numberOfLines={2}>
        {label}
      </AppText>
    </>
  );
  return onPress ? (
    <PressScale accessibilityRole="button" accessibilityLabel={`${label}: ${value}`} onPress={onPress} style={styles.tile}>
      {body}
    </PressScale>
  ) : (
    <View accessible accessibilityRole="summary" accessibilityLabel={`${label}: ${value}`} style={styles.tile}>
      {body}
    </View>
  );
}

function StayList({ rows, empty, onOpen, kind }: { rows: StayRow[]; empty: string; onOpen?: (id: number) => void; kind: 'arriving' | 'leaving' }) {
  if (!rows.length) {
    return (
      <View style={styles.emptyDay}>
        <Icon name={kind === 'arriving' ? 'sunny-outline' : 'moon-outline'} color={colors.textSecondary} />
        <AppText variant="meta">{empty}</AppText>
      </View>
    );
  }
  return (
    <View style={styles.group}>
      {rows.map((r, i) => (
        <Pressable
          key={`${r.id}-${i}`}
          accessibilityRole={onOpen ? 'button' : undefined}
          accessibilityLabel={`${r.guest_name ?? 'Guest'}, ${r.unit_name}, ${r.project}`}
          disabled={!onOpen}
          onPress={() => onOpen?.(r.id)}
          style={({ pressed }) => [styles.stay, i > 0 && styles.divider, pressed && styles.pressed]}
        >
          <Avatar name={r.guest_name || 'Guest'} size={sizes.avatarSm + 4} />
          <View style={styles.flex}>
            <AppText variant="bodyStrong" numberOfLines={1}>
              {r.guest_name || 'Guest'}
            </AppText>
            <AppText variant="meta" numberOfLines={1}>
              {[r.unit_name, r.project].filter(Boolean).join(' · ')}
            </AppText>
          </View>
          <Icon name={kind === 'arriving' ? 'log-in-outline' : 'log-out-outline'} size={sizes.iconSm} color={colors.textSecondary} />
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.page },
  content: { paddingBottom: spacing.xxxl },
  flex: { flex: 1 },
  band: { backgroundColor: colors.band, paddingHorizontal: screenPadding, paddingBottom: spacing.xxl + spacing.lg },
  bandRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  onBand: { color: colors.onBand },
  onBandSoft: { color: colors.onBandSoft },
  livePill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.sm, paddingVertical: 5, borderRadius: radii.full, backgroundColor: 'rgba(255,255,255,0.12)' },
  liveDot: { width: 7, height: 7, borderRadius: 4 },
  offline: { marginTop: spacing.sm },
  body: { marginTop: -(spacing.xxl + spacing.xs), paddingHorizontal: screenPadding, gap: spacing.lg },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  tile: {
    flexBasis: '47%',
    flexGrow: 1,
    gap: 2,
    padding: spacing.sm + 2,
    borderRadius: radii.lg,
    borderCurve: 'continuous',
    backgroundColor: colors.surface,
    boxShadow: shadows.raised,
  },
  banner: {
    flexBasis: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md - 2,
    borderRadius: radii.lg,
    borderCurve: 'continuous',
    backgroundColor: colors.surface,
    boxShadow: shadows.card,
  },
  tileIcon: { width: 34, height: 34, borderRadius: radii.md, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.xxs },
  alert: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md - 2, borderRadius: radii.lg, backgroundColor: colors.dangerTint },
  moneyCard: { gap: spacing.xs, padding: spacing.md, borderRadius: radii.lg, borderCurve: 'continuous', backgroundColor: colors.surface, boxShadow: shadows.card },
  moneyRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  moneyDivider: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', backgroundColor: colors.border },
  section: { gap: spacing.sm },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  segment: { flexDirection: 'row', padding: 3, borderRadius: radii.full, backgroundColor: colors.surfaceMuted },
  segmentItem: { paddingHorizontal: spacing.sm, paddingVertical: 5, borderRadius: radii.full },
  segmentOn: { backgroundColor: colors.surface, boxShadow: shadows.card },
  segmentTextOn: { color: colors.text },
  group: { backgroundColor: colors.surface, borderRadius: radii.lg, borderCurve: 'continuous', overflow: 'hidden', boxShadow: shadows.card },
  stay: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 60, paddingHorizontal: spacing.md - 2, paddingVertical: spacing.xs },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  pressed: { backgroundColor: colors.surfaceSelected },
  emptyDay: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, padding: spacing.md, borderRadius: radii.lg, backgroundColor: colors.surface },
  shortcuts: { flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.md },
  shortcut: { width: '25%', alignItems: 'center', gap: spacing.xxs, paddingHorizontal: 2 },
  shortcutIcon: { width: 52, height: 52, borderRadius: radii.lg, borderCurve: 'continuous', backgroundColor: colors.surface, boxShadow: shadows.card, alignItems: 'center', justifyContent: 'center' },
  shortcutText: { textAlign: 'center', color: colors.text },
});
