import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { GuestBooking } from '@/api/endpoints/guest';
import { toApiError } from '@/api/errors';
import { useMyBookings } from '@/api/guest-queries';
import { useSession } from '@/auth/session-store';
import { nightsBetween, todayInCairo } from '@/booking/stay';
import { DateBlock } from '@/components/guest';
import { PressScale } from '@/components/motion';
import { AppHeader, AppText, Card, EmptyState, ErrorState, Icon, LoadingIndicator, ScreenContainer, SecondaryButton, Segmented, StatusBadge, type Tone } from '@/components/ui';
import { useFormat, useT, type TranslationKey } from '@/i18n';
import { colors, radii, screenPadding, shadows, sizes, spacing } from '@/theme';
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

/** A trip: calendar leaf for the arrival day, the home, the dates and nights, status and total. */
function BookingCard({ b, past, onPress }: { b: GuestBooking; past: boolean; onPress: () => void }) {
  const t = useT();
  const f = useFormat();
  const l = useLabels();
  const title = b.unit_title || b.listing_title || '';
  const nights = nightsBetween(String(b.checkin).slice(0, 10), String(b.checkout).slice(0, 10));
  return (
    <PressScale accessibilityRole="button" accessibilityLabel={`${title}, ${f.date(b.checkin)}`} onPress={onPress} style={styles.card}>
      <DateBlock date={b.checkin} muted={past} />
      <View style={styles.cardBody}>
        <View style={styles.badges}>
          {b.is_current_stay ? <StatusBadge tone="info" label={t('bookings.current')} /> : <StatusBadge tone={STATUS_TONE[b.status] ?? 'neutral'} label={l.status(b.status)} />}
          {b.payment_status ? <StatusBadge tone={PAYMENT_TONE[b.payment_status] ?? 'neutral'} label={l.payment(b.payment_status)} /> : null}
        </View>
        <AppText variant="bodyStrong" numberOfLines={2}>
          {title}
        </AppText>
        <AppText variant="secondary">
          {f.date(b.checkin)} → {f.date(b.checkout)}
          {nights > 0 ? ` · ${nights === 1 ? t('common.night') : t('common.nights', { count: nights })}` : ''}
        </AppText>
        <View style={styles.row}>
          <AppText variant="meta" style={styles.flex}>
            #{b.id}
          </AppText>
          {b.total_egp ? <AppText variant="label">{f.money(b.total_egp, b.currency)}</AppText> : null}
        </View>
      </View>
      <Icon name="chevron-forward" size={sizes.iconSm} color={colors.textSecondary} />
    </PressScale>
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
  const isPast = (b: GuestBooking) => String(b.checkout).slice(0, 10) < today;
  const pastCount = all.filter(isPast).length;
  const items = all.filter((b) => (tab === 'upcoming' ? !isPast(b) : isPast(b)));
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
            <Segmented
              items={[
                { key: 'upcoming', label: t('bookings.upcoming'), count: bookings.data ? all.length - pastCount : undefined },
                { key: 'past', label: t('bookings.past'), count: bookings.data ? pastCount : undefined },
              ]}
              value={tab}
              onChange={setTab}
            />
          </View>
        }
        renderItem={({ item }) => <BookingCard b={item} past={tab === 'past'} onPress={() => router.push(`/guest/booking/${item.id}`)} />}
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
            <View style={styles.detailHead}>
              <DateBlock date={b.checkin} />
              <View style={styles.cardBody}>
                <View style={styles.badges}>
                  <StatusBadge tone={STATUS_TONE[b.status] ?? 'neutral'} label={l.status(b.status)} />
                  {b.payment_status ? <StatusBadge tone={PAYMENT_TONE[b.payment_status] ?? 'neutral'} label={l.payment(b.payment_status)} /> : null}
                </View>
                <AppText variant="title">{b.unit_title || b.listing_title}</AppText>
              </View>
            </View>
            <Card>
              <Line label={t('bookings.reference')} value={`#${b.id}`} />
              <Line label={t('book.checkIn')} value={f.date(b.checkin, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })} />
              <Line label={t('book.checkOut')} value={f.date(b.checkout, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })} />
              {b.guests ? <Line label={t('book.guests')} value={String(b.guests)} /> : null}
              {b.total_egp ? <Line label={t('bookings.totalPaid')} value={f.money(b.total_egp, b.currency)} /> : null}
              {b.payment_method ? <Line label={t('bookings.method')} value={b.payment_method} /> : null}
            </Card>
            {b.unit_slug || b.listing_slug ? <SecondaryButton title={t('bookings.viewHome')} icon="home-outline" onPress={() => router.push(`/guest/unit/${b.unit_slug || b.listing_slug}`)} /> : null}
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
  header: { gap: spacing.md, paddingTop: spacing.md, paddingBottom: spacing.md },
  card: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.surface, borderRadius: radii.lg, padding: spacing.sm, boxShadow: shadows.card },
  cardBody: { flex: 1, gap: spacing.xxs },
  detailHead: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  flex: { flex: 1 },
  line: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xxs },
});
