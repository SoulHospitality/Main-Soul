import { useRouter, type Href } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { StayRow } from '@/api/endpoints/pms';
import { useDashboardStats, useInboxBadge, useReservations } from '@/api/pms-queries';
import { useSession } from '@/auth/session-store';
import { todayInCairo } from '@/booking/stay';
import { AppText, Avatar, Icon, StatusBadge, type IconName } from '@/components/ui';
import { canOpenPage, canSeeDashboardStats, visibleModules, type ModuleKey } from '@/pms/access';
import { colors, radii, screenPadding, sizes, spacing } from '@/theme';
import { LiveStatus, LoadError, money, SkeletonRows } from './shared';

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
  promo_codes: '/staff/promo',
  hr: '/staff/hr',
  crm: '/staff/section/crm',
  inventory: '/staff/section/inventory',
};

/**
 * Every staff member's home. What it shows follows the website's permissions: the full dashboard
 * (KPIs, arrivals, departures, units not ready) only for people with the Dashboard page; others get today's
 * arrivals and departures from their own reservation list (already narrowed by the server) and their inbox.
 * Money appears only when the server sends it (finance roles).
 */
export function StaffDashboard() {
  const router = useRouter();
  const { staffUser, offline } = useSession();
  const full = canSeeDashboardStats(staffUser);
  const seesReservations = canOpenPage(staffUser, 'reservations');
  const seesInbox = canOpenPage(staffUser, 'inbox');
  const stats = useDashboardStats();
  const reservations = useReservations(!full);
  const badge = useInboxBadge();
  const name = staffUser?.full_name || staffUser?.username || 'there';
  const today = todayInCairo();

  // Without the dashboard page: today's arrivals/departures from the person's own (server-scoped) list.
  const own = useMemo(() => {
    if (full || !reservations.data) return null;
    const live = reservations.data.filter((r) => r.status !== 'cancelled');
    const toRow = (r: (typeof live)[number]): StayRow => ({ id: r.id, guest_name: r.guest_name, unit_name: r.unit_name ?? 'Unit', project: r.project ?? '' });
    return {
      arrivals: live.filter((r) => String(r.check_in).slice(0, 10) === today).map(toRow),
      departures: live.filter((r) => String(r.check_out).slice(0, 10) === today).map(toRow),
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

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.root}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}
      >
        <View style={styles.greeting}>
          <Avatar name={name} />
          <View style={styles.flex}>
            <AppText variant="title" numberOfLines={1} accessibilityRole="header">
              Hello, {name.split(' ')[0]}
            </AppText>
            <AppText variant="secondary">{ROLE_LABELS[staffUser?.role ?? ''] ?? staffUser?.role}</AppText>
          </View>
        </View>
        <View style={styles.badges}>
          <LiveStatus />
          {offline ? <StatusBadge tone="warning" label="Offline: showing your last session" /> : null}
        </View>

        {seesInbox ? (
          <Tile
            icon="chatbubbles-outline"
            label="Chats waiting for a reply"
            value={badge.data ?? (badge.isLoading ? '…' : '—')}
            tone={badge.data ? 'warning' : undefined}
            onPress={() => router.navigate('/staff/inbox')}
          />
        ) : null}

        {full ? (
          stats.error && !s ? (
            <LoadError error={stats.error} what="the dashboard" onRetry={() => void stats.refetch()} />
          ) : !s ? (
            <SkeletonRows count={4} />
          ) : (
            <>
              <View style={styles.grid}>
                <Tile icon="log-in-outline" label="Arrivals today" value={s.calendar.checkinsCount} />
                <Tile icon="log-out-outline" label="Departures today" value={s.calendar.checkoutsCount} />
                <Tile icon="pie-chart-outline" label="Occupancy this month" value={`${s.kpis.occupancy_rate_pct}%`} />
                <Tile icon="calendar-outline" label="Arrivals next 7 days" value={s.calendar.upcomingCheckins} />
              </View>
              {s.kpis.units_not_ready_today ? (
                <Tile icon="alert-circle-outline" tone="danger" label="Units not ready for today's guests" value={s.kpis.units_not_ready_today} />
              ) : null}
              {s.finance ? (
                <View style={styles.grid}>
                  <Tile icon="cash-outline" label="Revenue this month" value={money(s.finance.monthRevenue)} />
                  <Tile icon="wallet-outline" label="Still to collect" value={money(s.finance.pendingPayments)} />
                </View>
              ) : null}
              <StayList title="Arriving today" rows={s.calendar.checkinsToday} onOpen={openBooking} empty="No arrivals today." />
              <StayList title="Leaving today" rows={s.calendar.checkoutsToday} onOpen={openBooking} empty="No departures today." />
              {s.unitsAtRisk.length ? <StayList title="Not ready yet" rows={s.unitsAtRisk} onOpen={openBooking} empty="" /> : null}
            </>
          )
        ) : seesReservations ? (
          reservations.error && !reservations.data ? (
            <LoadError error={reservations.error} what="your reservations" onRetry={() => void reservations.refetch()} />
          ) : !own ? (
            <SkeletonRows count={3} />
          ) : (
            <>
              <View style={styles.grid}>
                <Tile icon="log-in-outline" label="Your arrivals today" value={own.arrivals.length} />
                <Tile icon="log-out-outline" label="Your departures today" value={own.departures.length} />
              </View>
              <StayList title="Arriving today" rows={own.arrivals} onOpen={openBooking} empty="No arrivals today." />
              <StayList title="Leaving today" rows={own.departures} onOpen={openBooking} empty="No departures today." />
            </>
          )
        ) : null}

        {shortcuts.length ? (
          <View style={styles.section}>
            <AppText variant="heading">Go to</AppText>
            <View style={styles.grid}>
              {shortcuts.map((m) => (
                <Pressable
                  key={m.key}
                  accessibilityRole="button"
                  accessibilityLabel={m.label}
                  onPress={() => router.navigate(MODULE_ROUTES[m.key]!)}
                  style={({ pressed }) => [styles.shortcut, pressed && styles.pressed]}
                >
                  <Icon name={m.icon} color={colors.primary} />
                  <AppText variant="label">{m.label}</AppText>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function Tile({
  icon,
  label,
  value,
  tone,
  onPress,
}: {
  icon: IconName;
  label: string;
  value: string | number;
  tone?: 'warning' | 'danger';
  onPress?: () => void;
}) {
  const color = tone === 'danger' ? colors.danger : tone === 'warning' ? colors.warning : colors.text;
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : 'summary'}
      accessibilityLabel={`${label}: ${value}`}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.tile, pressed && styles.pressed]}
    >
      <Icon name={icon} color={tone ? color : colors.primary} />
      <AppText variant="title" style={[styles.tabular, { color }]}>
        {value}
      </AppText>
      <AppText variant="secondary">{label}</AppText>
    </Pressable>
  );
}

function StayList({ title, rows, empty, onOpen }: { title: string; rows: StayRow[]; empty: string; onOpen?: (id: number) => void }) {
  return (
    <View style={styles.section}>
      <AppText variant="heading">{title}</AppText>
      {rows.length ? (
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
              <View style={styles.flex}>
                <AppText variant="bodyStrong" numberOfLines={1}>
                  {r.guest_name || 'Guest'}
                </AppText>
                <AppText variant="secondary" numberOfLines={1}>
                  {[r.unit_name, r.project].filter(Boolean).join(' · ')}
                </AppText>
              </View>
              {onOpen ? <Icon name="chevron-forward" size={sizes.iconSm} color={colors.textSecondary} /> : null}
            </Pressable>
          ))}
        </View>
      ) : (
        <AppText variant="secondary">{empty}</AppText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.page },
  content: { padding: screenPadding, gap: spacing.md, paddingBottom: spacing.xxxl },
  flex: { flex: 1 },
  greeting: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  badges: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  tile: {
    flexGrow: 1,
    flexBasis: '45%',
    gap: spacing.xxs,
    padding: spacing.md,
    borderRadius: radii.lg,
    borderCurve: 'continuous',
    backgroundColor: colors.surface,
  },
  tabular: { fontVariant: ['tabular-nums'] },
  section: { gap: spacing.xs },
  group: { backgroundColor: colors.surface, borderRadius: radii.lg, borderCurve: 'continuous', overflow: 'hidden' },
  stay: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: sizes.controlHeight, paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  pressed: { backgroundColor: colors.surfaceSelected },
  shortcut: {
    flexGrow: 1,
    flexBasis: '45%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: sizes.controlHeight,
    paddingHorizontal: spacing.md,
    borderRadius: radii.md,
    borderCurve: 'continuous',
    backgroundColor: colors.surface,
  },
});
