import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { GuestBooking } from '@/api/endpoints/guest';
import { toApiError } from '@/api/errors';
import { useMyBookings } from '@/api/guest-queries';
import { useSession } from '@/auth/session-store';
import { todayInCairo } from '@/booking/stay';
import { Chip } from '@/components/guest';
import { AppHeader, AppText, Card, EmptyState, ErrorState, LoadingIndicator, ScreenContainer, SecondaryButton, StatusBadge, type Tone } from '@/components/ui';
import { useFormat, useT, type TranslationKey } from '@/i18n';
import { colors, screenPadding, spacing } from '@/theme';
import { SignInPrompt } from './shared';

const STATUS_TONE: Record<string, Tone> = { confirmed: 'success', pending: 'warning', held: 'warning', cancelled: 'danger', completed: 'neutral' };
const PAYMENT_TONE: Record<string, Tone> = { paid: 'success', partially_paid: 'info', pending: 'warning', failed: 'danger', refunded: 'neutral' };

function useLabels() {
  const t = useT();
  // Unknown server values are shown as sent rather than as a missing-translation key.
  const label = (key: string, raw: string) => {
    const text = t(key as TranslationKey);
    return text === key ? raw : text;
  };
  return {
    status: (s: string) => label(`bookings.status.${s}`, s),
    payment: (s: string) => label(`bookings.payment.${s}`, s),
  };
}

function BookingCard({ b, onPress }: { b: GuestBooking; onPress: () => void }) {
  const t = useT();
  const f = useFormat();
  const l = useLabels();
  return (
    <Card onPress={onPress} accessibilityLabel={`${b.unit_title || b.listing_title}, ${f.date(b.checkin)}`}>
      <View style={styles.badges}>
        <StatusBadge tone={STATUS_TONE[b.status] ?? 'neutral'} label={l.status(b.status)} />
        {b.payment_status ? <StatusBadge tone={PAYMENT_TONE[b.payment_status] ?? 'neutral'} label={l.payment(b.payment_status)} /> : null}
        {b.is_current_stay ? <StatusBadge tone="info" label={t('bookings.current')} /> : null}
      </View>
      <AppText variant="bodyStrong" numberOfLines={2}>
        {b.unit_title || b.listing_title}
      </AppText>
      <AppText variant="secondary">
        {f.date(b.checkin)} → {f.date(b.checkout)}
      </AppText>
      <View style={styles.row}>
        <AppText variant="caption" style={styles.flex}>
          #{b.id}
        </AppText>
        {b.total_egp ? <AppText variant="label">{f.money(b.total_egp, b.currency)}</AppText> : null}
      </View>
    </Card>
  );
}

export function GuestBookings() {
  const t = useT();
  const router = useRouter();
  const signedIn = useSession((s) => s.status === 'guest');
  const bookings = useMyBookings();
  const [tab, setTab] = useState<'upcoming' | 'past'>('upcoming');
  if (!signedIn) {
    return (
      <ScreenContainer>
        <SignInPrompt title={t('bookings.signInTitle')} message={t('bookings.signInBody')} />
      </ScreenContainer>
    );
  }
  const today = todayInCairo();
  const all = bookings.data ?? [];
  const items = all.filter((b) => (tab === 'upcoming' ? String(b.checkout).slice(0, 10) >= today : String(b.checkout).slice(0, 10) < today));
  if (tab === 'upcoming') items.sort((a, b) => String(a.checkin).localeCompare(String(b.checkin)));

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.root}>
      <FlatList
        data={items}
        keyExtractor={(b) => String(b.id)}
        contentContainerStyle={styles.list}
        ItemSeparatorComponent={() => <View style={{ height: spacing.sm }} />}
        ListHeaderComponent={
          <View style={styles.header}>
            <AppText variant="title" accessibilityRole="header">
              {t('bookings.title')}
            </AppText>
            <View style={styles.row}>
              <Chip label={t('bookings.upcoming')} selected={tab === 'upcoming'} onPress={() => setTab('upcoming')} />
              <Chip label={t('bookings.past')} selected={tab === 'past'} onPress={() => setTab('past')} />
            </View>
          </View>
        }
        renderItem={({ item }) => <BookingCard b={item} onPress={() => router.push(`/guest/booking/${item.id}`)} />}
        refreshControl={<RefreshControl refreshing={bookings.isRefetching} onRefresh={() => void bookings.refetch()} tintColor={colors.primary} />}
        ListEmptyComponent={
          bookings.isLoading ? (
            <LoadingIndicator label={t('common.loading')} />
          ) : bookings.error ? (
            <ErrorState title={t('common.offlineError')} message={toApiError(bookings.error).message} onRetry={() => bookings.refetch()} />
          ) : (
            <EmptyState icon="calendar-outline" title={t('bookings.emptyTitle')} message={t('bookings.emptyBody')} actionLabel={t('bookings.explore')} onAction={() => router.navigate('/guest/explore')} />
          )
        }
      />
    </SafeAreaView>
  );
}

/** Read-only details from the guest's own bookings list; changes go through the team (no guest cancel endpoint exists). */
export function BookingDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const t = useT();
  const f = useFormat();
  const l = useLabels();
  const bookings = useMyBookings();
  const b = bookings.data?.find((x) => String(x.id) === String(id));
  const back = () => (router.canGoBack() ? router.back() : router.replace('/guest/bookings'));
  return (
    <View style={styles.root}>
      <AppHeader title={t('bookings.detail')} onBack={back} />
      <ScreenContainer scroll edges={['left', 'right', 'bottom']}>
        {!b ? (
          bookings.isLoading ? (
            <LoadingIndicator label={t('common.loading')} />
          ) : bookings.error ? (
            <ErrorState title={t('common.offlineError')} message={toApiError(bookings.error).message} onRetry={() => bookings.refetch()} />
          ) : (
            <EmptyState icon="help-circle-outline" title={t('bookings.emptyTitle')} />
          )
        ) : (
          <>
            <View style={styles.badges}>
              <StatusBadge tone={STATUS_TONE[b.status] ?? 'neutral'} label={l.status(b.status)} />
              {b.payment_status ? <StatusBadge tone={PAYMENT_TONE[b.payment_status] ?? 'neutral'} label={l.payment(b.payment_status)} /> : null}
            </View>
            <AppText variant="title">{b.unit_title || b.listing_title}</AppText>
            <Card>
              <Line label={t('bookings.reference')} value={`#${b.id}`} />
              <Line label={t('book.checkIn')} value={f.date(b.checkin, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })} />
              <Line label={t('book.checkOut')} value={f.date(b.checkout, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })} />
              {b.guests ? <Line label={t('book.guests')} value={String(b.guests)} /> : null}
              {b.total_egp ? <Line label={t('bookings.totalPaid')} value={f.money(b.total_egp, b.currency)} /> : null}
              {b.payment_method ? <Line label={t('bookings.method')} value={b.payment_method} /> : null}
            </Card>
            {b.unit_slug || b.listing_slug ? <SecondaryButton title={t('unit.about')} onPress={() => router.push(`/guest/unit/${b.unit_slug || b.listing_slug}`)} /> : null}
            <AppText variant="secondary">{t('bookings.contactToChange')}</AppText>
            <SecondaryButton title={t('home.contact')} icon="chatbubble-ellipses-outline" onPress={() => router.navigate('/guest/support')} />
          </>
        )}
      </ScreenContainer>
    </View>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.line}>
      <AppText variant="secondary" style={styles.flex}>
        {label}
      </AppText>
      <AppText variant="bodyStrong" selectable>
        {value}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.page },
  list: { paddingHorizontal: screenPadding, paddingBottom: spacing.xxxl, flexGrow: 1 },
  header: { gap: spacing.sm, paddingTop: spacing.md, paddingBottom: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  flex: { flex: 1 },
  line: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xxs },
});
