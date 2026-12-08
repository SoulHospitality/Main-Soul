import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Linking, RefreshControl, ScrollView, StyleSheet, TextInput as RNTextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Reservation } from '@/api/endpoints/pms';
import { toApiError } from '@/api/errors';
import { useReservation, useReservations, useStayAction } from '@/api/pms-queries';
import { useSession } from '@/auth/session-store';
import { todayInCairo } from '@/booking/stay';
import { Chip, Section } from '@/components/guest';
import { AppText, Card, ConfirmationDialog, EmptyState, LoadingIndicator, PrimaryButton, SearchInput, SecondaryButton } from '@/components/ui';
import { canOpenPage, canWritePage, canRunCheckins } from '@/pms/access';
import { colors, radii, screenPadding, spacing, type } from '@/theme';
import { day, Field, label, ListRow, LoadError, money, PageGate, PAYMENT_TONE, RESERVATION_TONE, SkeletonRows, StackScreen, RowGap, StaffHeader, MoneyStrip, StayHero } from './shared';
import { SectionLinks } from './records';

type Filter = 'upcoming' | 'arriving' | 'leaving' | 'in_house' | 'pending' | 'cancelled' | 'all';
const FILTERS: { key: Filter; text: string }[] = [
  { key: 'upcoming', text: 'Upcoming' },
  { key: 'arriving', text: 'Arriving today' },
  { key: 'leaving', text: 'Leaving today' },
  { key: 'in_house', text: 'In house' },
  { key: 'pending', text: 'Pending' },
  { key: 'cancelled', text: 'Cancelled' },
  { key: 'all', text: 'All' },
];

const d10 = (s: string | null | undefined) => String(s ?? '').slice(0, 10);

/** Filters and search over the person's own list (the server already decides which reservations they may see). */
export function filterReservations(rows: Reservation[], filter: Filter, search: string, today: string): Reservation[] {
  const live = (r: Reservation) => r.status !== 'cancelled';
  const match: Record<Filter, (r: Reservation) => boolean> = {
    upcoming: (r) => live(r) && d10(r.check_in) >= today,
    arriving: (r) => live(r) && d10(r.check_in) === today,
    leaving: (r) => live(r) && d10(r.check_out) === today,
    in_house: (r) => (r.status === 'checked_in' || r.status === 'confirmed') && d10(r.check_in) <= today && d10(r.check_out) > today,
    pending: (r) => r.status === 'pending',
    cancelled: (r) => r.status === 'cancelled',
    all: () => true,
  };
  const term = search.trim().toLowerCase();
  const digits = term.replace(/\D/g, '');
  const found = rows.filter(match[filter]).filter((r) => {
    if (!term) return true;
    const text = [r.reference, r.guest_name, r.guest_email, r.unit_name, r.unit_title, r.project, String(r.id)].join(' ').toLowerCase();
    return text.includes(term) || (digits.length >= 4 && String(r.guest_phone ?? '').replace(/\D/g, '').includes(digits));
  });
  // Upcoming and today's lists read soonest first; the rest newest first (as the server sends them).
  if (filter === 'upcoming' || filter === 'arriving') return [...found].sort((a, b) => d10(a.check_in).localeCompare(d10(b.check_in)));
  return found;
}

export function StaffBookings() {
  return (
    <SafeAreaView edges={['left', 'right']} style={styles.root}>
      <PageGate pages={['reservations', 'website_bookings', 'schedule']} what="Bookings">
        <BookingsHome />
      </PageGate>
    </SafeAreaView>
  );
}

/** Reservations when the person has them; otherwise the other Bookings pages they may open. */
function BookingsHome() {
  const reservations = useSession((s) => canOpenPage(s.staffUser, 'reservations'));
  if (reservations) return <BookingList />;
  return (
    <View style={styles.pad}>
      <StaffHeader title="Bookings" />
      <SectionLinks module="bookings" embedded />
    </View>
  );
}

function BookingList() {
  const router = useRouter();
  const canCreate = useSession((st) => canWritePage(st.staffUser, 'reservations'));
  const list = useReservations();
  const [filter, setFilter] = useState<Filter>('upcoming');
  const [search, setSearch] = useState('');
  const today = todayInCairo();
  const items = useMemo(() => filterReservations(list.data ?? [], filter, search, today), [list.data, filter, search, today]);
  return (
    <FlatList
      data={items}
      keyExtractor={(r) => String(r.id)}
      contentContainerStyle={styles.list}
      keyboardShouldPersistTaps="handled"
      initialNumToRender={15}
      ItemSeparatorComponent={RowGap}
      refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} tintColor={colors.primary} />}
      ListHeaderComponent={
        <View style={styles.header}>
          <StaffHeader title="Bookings" subtitle={new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Cairo' }).format(new Date())} />
          {canCreate ? <PrimaryButton title="New reservation" onPress={() => router.push('/staff/bookings/new')} /> : null}
          <SearchInput value={search} onChangeText={setSearch} placeholder="Guest, phone, unit or reference" />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            {FILTERS.map((f) => (
              <Chip key={f.key} label={f.text} selected={filter === f.key} onPress={() => setFilter(f.key)} />
            ))}
          </ScrollView>
          {list.data ? <AppText variant="secondary">{items.length === 1 ? '1 booking' : `${items.length} bookings`}</AppText> : null}
        </View>
      }
      ListFooterComponent={<SectionLinks module="bookings" exclude="/staff/bookings" embedded />}
      ListEmptyComponent={
        list.isLoading ? (
          <SkeletonRows />
        ) : list.error ? (
          <LoadError error={list.error} what="bookings" onRetry={() => void list.refetch()} />
        ) : (
          <EmptyState icon="calendar-outline" title="No bookings" message={search ? 'Try another name, number or unit.' : 'Try another filter.'} />
        )
      }
      renderItem={({ item }) => (
        <ListRow
          avatar={item.guest_name || 'Guest'}
          title={item.guest_name || `Booking #${item.id}`}
          subtitle={`${item.unit_name ?? 'Unit'}${item.project ? ` · ${item.project}` : ''}\n${day(item.check_in)} → ${day(item.check_out)}`}
          meta={`#${item.id}`}
          badge={{ tone: RESERVATION_TONE[item.status] ?? 'neutral', label: label(item.status) }}
          onPress={() => router.push(`/staff/bookings/${item.id}`)}
        />
      )}
    />
  );
}

export function StaffBooking() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <StackScreen title={`Booking #${id}`}>
      <PageGate pages={['reservations']} what="Bookings">
        <BookingDetail id={Number(id)} />
      </PageGate>
    </StackScreen>
  );
}

function BookingDetail({ id }: { id: number }) {
  const user = useSession((s) => s.staffUser);
  const r = useReservation(id);
  const stay = useStayAction(id);
  const [confirm, setConfirm] = useState<null | 'checkin' | 'checkout'>(null);
  const [comment, setComment] = useState('');
  const today = todayInCairo();

  if (!r.data) {
    if (r.error) return <LoadError error={r.error} what="this booking" onRetry={() => void r.refetch()} />;
    return <LoadingIndicator label="Loading booking" />;
  }
  const b = r.data;
  const ops = canRunCheckins(user);
  const canCheckIn = ops && b.status === 'confirmed' && d10(b.check_in) <= today && d10(b.check_out) > today;
  const canCheckOut = ops && b.status === 'checked_in' && d10(b.check_out) <= today;
  // Operations agents must leave a handover comment (the server enforces it too).
  const commentRequired = user?.role === 'operations';
  const run = () => {
    if (!confirm || stay.isPending) return;
    stay.mutate(confirm === 'checkin' ? { kind: 'checkin', comment } : { kind: 'checkout' }, {
      onSuccess: () => {
        setConfirm(null);
        setComment('');
      },
      onError: () => setConfirm(null),
    });
  };

  return (
    <ScrollView
      contentContainerStyle={styles.detail}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={r.isRefetching} onRefresh={() => void r.refetch()} tintColor={colors.primary} />}
    >
      <StayHero
        name={b.guest_name || 'Guest'}
        place={[b.unit_name, b.unit_title !== b.unit_name ? b.unit_title : null, b.project].filter(Boolean).join(' · ')}
        checkIn={b.check_in}
        checkOut={b.check_out}
        nights={b.nights}
        badges={[
          { tone: RESERVATION_TONE[b.status] ?? 'neutral', label: label(b.status) },
          ...(b.payment_status ? [{ tone: PAYMENT_TONE[b.payment_status] ?? 'neutral', label: `Payment: ${label(b.payment_status)}` }] : []),
        ]}
      />
      {b.total_amount != null ? (
        <MoneyStrip
          items={[
            { label: 'Total', value: money(b.total_amount, b.currency) },
            { label: 'Paid', value: money(b.amount_paid ?? 0, b.currency), tone: 'success' },
            ...(b.amount_to_pay != null ? [{ label: 'To collect', value: money(b.amount_to_pay, b.currency), tone: b.amount_to_pay > 0 ? ('warning' as const) : undefined }] : []),
          ]}
        />
      ) : null}
      <Section title="Guest">
        <Card>
          <Field name="Phone" value={b.guest_phone} selectable />
          <Field name="Email" value={b.guest_email} selectable />
          {b.guest_phone ? (
            <View style={styles.contactRow}>
              <SecondaryButton title="Call" icon="call-outline" onPress={() => Linking.openURL(`tel:${b.guest_phone}`)} style={styles.flex} />
              <SecondaryButton title="WhatsApp" icon="logo-whatsapp" onPress={() => Linking.openURL(`https://wa.me/${String(b.guest_phone).replace(/\D/g, '')}`)} style={styles.flex} />
            </View>
          ) : null}
        </Card>
      </Section>
      <Section title="Details">
        <Card>
          <Field name="Booking" value={`#${b.id}`} selectable />
          <Field name="Source" value={label(b.booking_source)} />
          <Field name="Sales" value={b.sales_person_name} />
          <Field name="Created by" value={b.created_by_name} />
        </Card>
      </Section>
      {b.notes || b.booking_notes ? (
        <Section title="Notes">
          <Card>
            {b.notes ? <AppText variant="body" selectable>{b.notes}</AppText> : null}
            {b.booking_notes ? <AppText variant="secondary" selectable>{b.booking_notes}</AppText> : null}
          </Card>
        </Section>
      ) : null}

      {stay.error ? (
        <AppText variant="secondary" style={styles.error} accessibilityRole="alert">
          {toApiError(stay.error).message}
        </AppText>
      ) : null}
      {canCheckIn ? (
        <Section title="Check-in">
          <RNTextInput
            accessibilityLabel="Handover comment"
            value={comment}
            onChangeText={setComment}
            placeholder={commentRequired ? 'Handover comment (required)' : 'Handover comment'}
            placeholderTextColor={colors.placeholder}
            multiline
            maxLength={4000}
            style={[type.body, styles.comment]}
          />
          <PrimaryButton title="Hand over the unit" disabled={commentRequired && !comment.trim()} loading={stay.isPending} onPress={() => setConfirm('checkin')} />
        </Section>
      ) : null}
      {canCheckOut ? <PrimaryButton title="Complete check-out" loading={stay.isPending} onPress={() => setConfirm('checkout')} /> : null}
      <AppText variant="caption">Editing, moving or cancelling a booking is done on the website PMS.</AppText>

      <ConfirmationDialog
        visible={confirm !== null}
        title={confirm === 'checkin' ? 'Hand over the unit?' : 'Complete the check-out?'}
        message={
          confirm === 'checkin'
            ? `${b.guest_name ?? 'The guest'} is checked in and the unit is marked occupied.`
            : 'The stay is closed and the unit goes to housekeeping.'
        }
        confirmLabel={confirm === 'checkin' ? 'Check in' : 'Check out'}
        busy={stay.isPending}
        onConfirm={run}
        onCancel={() => setConfirm(null)}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.page },
  pad: { flex: 1, padding: screenPadding },
  list: { paddingHorizontal: screenPadding, paddingBottom: spacing.xxxl },
  header: { gap: spacing.sm, paddingTop: spacing.md, paddingBottom: spacing.md },
  chips: { gap: spacing.xs, paddingRight: spacing.lg },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  detail: { padding: screenPadding, gap: spacing.md, paddingBottom: spacing.xxxl },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xxs },
  flex: { flex: 1 },
  contactRow: { flexDirection: 'row', gap: spacing.xs, marginTop: spacing.xs },
  comment: { minHeight: 80, padding: spacing.sm, backgroundColor: colors.surface, borderRadius: radii.md, textAlignVertical: 'top' },
  error: { color: colors.danger },
});
