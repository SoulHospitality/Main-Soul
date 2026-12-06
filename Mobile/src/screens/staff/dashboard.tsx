import { useRouter, type Href } from 'expo-router';
import { useState } from 'react';
import { Modal, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { DASHBOARD_PRESETS, periodLabel, presetRange } from '@pms/dashboardPeriods';
import { useQueryClient } from '@tanstack/react-query';
import type { StayRow } from '@/api/endpoints/pms';
import { useDashboardStats, useInboxBadge, useReservations } from '@/api/pms-queries';
import { useAttendance, useCleans, useOpsCheckins, useOpsCheckouts, useRequests } from '@/api/week4-queries';
import { useSession } from '@/auth/session-store';
import { addDays, todayInCairo } from '@/booking/stay';
import { DateRangeCalendar } from '@/components/guest/date-range-calendar';
import { PageHead, PmsButton, PmsChip, StatCard } from '@/components/pms/kit';
import { AppText, type IconName } from '@/components/ui';
import { canOpenPage, canSeeDashboardStats } from '@/pms/access';
import { useStaffNotifications } from '@/pms/notifications';
import { pmsColors, pmsFonts, usePmsTheme, type PmsTone } from '@/theme/pms';
import { ListRow, LoadError, money, SkeletonRows } from './shared';

interface Tile {
  key: string;
  label: string;
  value: string | number;
  hint?: string;
  icon?: IconName;
  tone?: PmsTone;
  href?: Href;
}

const longDate = () => new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric', timeZone: 'Africa/Cairo' }).format(new Date());
const d10 = (s: string | null | undefined) => String(s ?? '').slice(0, 10);

/**
 * The website PMS dashboard on a phone: "Welcome back" heading, then stat cards. The CEO sees the business numbers
 * (units, occupancy, ADR, reservations, today's arrivals and departures); everyone else sees the numbers of their
 * own work: arrivals and departures, cleaning, chats waiting, requests to review, who is late, their bookings.
 */
export function StaffDashboard() {
  const router = useRouter();
  const qc = useQueryClient();
  const theme = usePmsTheme();
  const user = useSession((s) => s.staffUser);
  const ceo = canSeeDashboardStats(user);
  const can = (p: string) => canOpenPage(user, p);
  const today = todayInCairo();
  // CEO only: pick the period the figures cover. Today's arrivals and departures stay on today.
  const isCeo = user?.role === 'admin';
  const [preset, setPreset] = useState('this_month');
  const [customRange, setCustomRange] = useState<{ from: string; to: string } | null>(null);
  const [picking, setPicking] = useState(false);
  const range = !isCeo ? null : preset === 'custom' ? customRange : presetRange(preset, today);

  const stats = useDashboardStats(range);
  const period = stats.data?.period;
  const periodText = period?.custom ? periodLabel(period.from, period.to) : 'MTD';
  const inbox = useInboxBadge();
  const checkins = useOpsCheckins('today');
  const checkouts = useOpsCheckouts('today');
  const cleans = useCleans('today');
  const reservations = useReservations(!ceo);
  const leave = useRequests('leave', false);
  const wfh = useRequests('wfh', false);
  const loans = useRequests('loan', false);
  const att = useAttendance(Number(today.slice(0, 4)), Number(today.slice(5, 7)));
  const notes = useStaffNotifications();

  const tiles: Tile[] = [];
  if (ceo && stats.data) {
    const k = stats.data.kpis;
    tiles.push(
      { key: 'units', label: 'Total units', value: stats.data.units.total, hint: `${stats.data.projectStats.length} projects`, icon: 'business-outline', href: '/staff/units' },
      { key: 'occ', label: `Occupancy (${periodText})`, value: `${Math.round(k.occupancy_rate_pct)}%`, hint: `${k.booked_nights} / ${k.available_nights} nights`, icon: 'calendar-outline' },
      { key: 'adr', label: 'ADR', value: money(k.adr ?? 0), hint: `RevPAR ${money(k.revpar ?? 0)}`, icon: 'trending-up-outline' },
      ...(stats.data.finance
        ? [{ key: 'rev', label: period?.custom ? `Revenue (${periodText})` : 'Revenue this month', value: money(stats.data.finance.monthRevenue), hint: `${money(stats.data.finance.monthPaid)} collected`, icon: 'cash-outline' as IconName }]
        : []),
      { key: 'res', label: 'Total reservations', value: stats.data.reservations.total, hint: 'Across all projects', icon: 'calendar-number-outline', href: '/staff/bookings' },
      { key: 'in', label: 'Check-ins today', value: stats.data.calendar.checkinsCount, hint: stats.data.calendar.checkinsCount ? undefined : 'No arrivals today', icon: 'log-in-outline', href: '/staff/operations' },
      { key: 'out', label: 'Check-outs today', value: stats.data.calendar.checkoutsCount, hint: stats.data.calendar.checkoutsCount ? undefined : 'No departures today', icon: 'log-out-outline', href: '/staff/operations' },
    );
    if (k.units_not_ready_today) tiles.push({ key: 'risk', label: 'Units not ready', value: k.units_not_ready_today, hint: 'Guests arriving today', tone: 'red', href: '/staff/operations' });
  }
  if (!ceo && can('ops_checkins')) {
    const inTodo = (checkins.data ?? []).filter((c) => !c.ops_handed_over && c.status !== 'cancelled').length;
    const outTodo = (checkouts.data ?? []).filter((c) => c.status !== 'checked_out' && c.status !== 'cancelled').length;
    tiles.push(
      { key: 'in', label: 'Check-ins', value: inTodo, hint: `${checkins.data?.length ?? 0} arrivals today`, icon: 'key-outline', href: '/staff/operations' },
      { key: 'out', label: 'Checkouts', value: outTodo, hint: `${checkouts.data?.length ?? 0} departures today`, icon: 'exit-outline', href: '/staff/operations' },
    );
  }
  if (!ceo && can('hk_today')) {
    const toClean = (cleans.data ?? []).filter((t) => !t.cleaned).length;
    tiles.push({ key: 'clean', label: 'Cleans', value: toClean, hint: `${cleans.data?.length ?? 0} today`, icon: 'sparkles-outline', href: '/staff/operations' });
  }
  if (can('inbox') && inbox.data != null) tiles.push({ key: 'inbox', label: 'Chats waiting', value: inbox.data, hint: 'Need a reply', icon: 'chatbubbles-outline', tone: inbox.data ? 'amber' : undefined, href: '/staff/inbox' });
  if (!ceo && can('reservations') && reservations.data) {
    const live = reservations.data.filter((r) => r.status !== 'cancelled');
    const week = addDays(today, 7);
    tiles.push(
      { key: 'arrivals', label: 'Arrivals this week', value: live.filter((r) => d10(r.check_in) >= today && d10(r.check_in) <= week).length, icon: 'calendar-outline', href: '/staff/bookings' },
      { key: 'pending', label: 'Pending payment', value: live.filter((r) => r.payment_status === 'pending' || r.payment_status === 'partial').length, tone: 'amber', href: '/staff/bookings' },
      { key: 'confirmed', label: 'Confirmed', value: live.filter((r) => r.status === 'confirmed').length, tone: 'green', href: '/staff/bookings' },
    );
  }
  if (can('requests')) {
    const review = [...(leave.data ?? []), ...(wfh.data ?? []), ...(loans.data ?? [])].filter((r) => r.status === 'pending' && (r.can_review_slots?.length ?? 0) > 0).length;
    if (review || ceo) tiles.push({ key: 'review', label: 'Requests to review', value: review, icon: 'document-text-outline', tone: review ? 'amber' : undefined, href: '/staff/hr/review' });
  }
  if (can('attendance') && att.data) {
    const todayCells = Object.entries(att.data.cells).filter(([k]) => k.endsWith(`|${today}`)).map(([, c]) => c.status);
    tiles.push(
      { key: 'late', label: 'Late today', value: todayCells.filter((s) => s === 'late').length, tone: 'amber', href: '/staff/attendance' },
      { key: 'absent', label: 'No show today', value: todayCells.filter((s) => s === 'no_show' || s === 'absent').length, tone: 'red', href: '/staff/attendance' },
      { key: 'leave', label: 'On holiday today', value: todayCells.filter((s) => s === 'holiday').length, tone: 'sky', href: '/staff/attendance' },
    );
  }
  if (notes.data) tiles.push({ key: 'notes', label: 'Notifications', value: notes.data.unreadCount, hint: 'Unread', icon: 'notifications-outline', href: '/staff/notifications' });

  const loading = (ceo && stats.isLoading) || (!tiles.length && (checkins.isLoading || reservations.isLoading || inbox.isLoading));
  const refreshing = stats.isRefetching || checkins.isRefetching || reservations.isRefetching;
  const refresh = () => void qc.invalidateQueries({ queryKey: ['pms'] });
  const arrivals: StayRow[] = ceo ? (stats.data?.calendar.checkinsToday ?? []) : [];

  return (
    <ScrollView contentContainerStyle={styles.page} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={theme.accent} />}>
      <PageHead eyebrow={`${theme.eyebrow} · Dashboard`} title="Dashboard" subtitle={`Welcome back, ${user?.full_name || user?.username || ''} — ${longDate()}`} />
      {isCeo && ceo ? (
        <View style={styles.periodBox}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            {DASHBOARD_PRESETS.map((p) => (
              <PmsChip
                key={p.key}
                label={p.key === 'custom' && customRange ? periodLabel(customRange.from, customRange.to) : p.label}
                icon={p.key === 'custom' ? 'calendar-outline' : undefined}
                selected={preset === p.key}
                onPress={() => {
                  setPreset(p.key);
                  if (p.key === 'custom') setPicking(true);
                }}
              />
            ))}
          </ScrollView>
          {period ? (
            <AppText style={styles.periodNote}>
              {periodLabel(period.from, period.to)} · today’s arrivals and departures stay on today
            </AppText>
          ) : null}
        </View>
      ) : null}
      {loading ? (
        <SkeletonRows count={4} />
      ) : ceo && stats.error ? (
        <LoadError error={stats.error} what="the dashboard" onRetry={() => void stats.refetch()} />
      ) : (
        <View style={styles.tiles}>
          {tiles.map((t) => (
            <StatCard key={t.key} label={t.label} value={t.value} hint={t.hint} icon={t.icon} tone={t.tone} onPress={t.href ? () => router.push(t.href!) : undefined} />
          ))}
        </View>
      )}
      {arrivals.length ? (
        <View style={styles.block}>
          <AppText style={styles.blockTitle}>Arriving today</AppText>
          {arrivals.map((r) => (
            <ListRow key={r.id} avatar={r.guest_name || 'Guest'} title={r.guest_name || `Booking #${r.id}`} subtitle={[r.unit_name, r.project].filter(Boolean).join(' · ')} onPress={() => router.push(`/staff/bookings/${r.id}`)} />
          ))}
        </View>
      ) : null}
      <PeriodPicker
        visible={picking}
        today={today}
        onClose={() => {
          setPicking(false);
          if (!customRange) setPreset('this_month');
        }}
        onApply={(r) => {
          setCustomRange(r);
          setPicking(false);
        }}
      />
    </ScrollView>
  );
}

/** Pick a custom period on a calendar (past dates allowed). */
function PeriodPicker({ visible, today, onClose, onApply }: { visible: boolean; today: string; onClose: () => void; onApply: (r: { from: string; to: string }) => void }) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const [sel, setSel] = useState<{ checkin: string | null; checkout: string | null }>({ checkin: null, checkout: null });
  const shift = (delta: number) => {
    const [y, m] = month.split('-').map(Number) as [number, number];
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    setMonth(d.toISOString().slice(0, 7));
  };
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <ScrollView contentContainerStyle={styles.sheet}>
        <View style={styles.sheetHead}>
          <AppText style={styles.blockTitle}>Choose a period</AppText>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={8}>
            <AppText style={styles.close}>Close</AppText>
          </Pressable>
        </View>
        <AppText style={styles.periodNote}>Tap the first day, then the last day.</AppText>
        <DateRangeCalendar month={month} today="1900-01-01" blocked={NO_DAYS} checkin={sel.checkin} checkout={sel.checkout} onChange={setSel} onMonthChange={shift} />
        <AppText style={styles.periodNote}>{sel.checkin && sel.checkout ? periodLabel(sel.checkin, sel.checkout) : ' '}</AppText>
        <PmsButton title="Apply" disabled={!sel.checkin || !sel.checkout} onPress={() => sel.checkin && sel.checkout && onApply({ from: sel.checkin, to: sel.checkout })} />
      </ScrollView>
    </Modal>
  );
}

const NO_DAYS = new Set<string>();

const styles = StyleSheet.create({
  page: { padding: 16, paddingBottom: 40, gap: 16 },
  tiles: { gap: 12 },
  block: { gap: 8 },
  blockTitle: { fontFamily: pmsFonts.semibold, fontSize: 17, color: pmsColors.ink, marginTop: 4 },
  periodBox: { gap: 6 },
  chips: { gap: 8, paddingVertical: 2 },
  periodNote: { fontSize: 13, color: pmsColors.muted },
  sheet: { padding: 20, gap: 14 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  close: { fontFamily: pmsFonts.semibold, color: pmsColors.ink },
});
