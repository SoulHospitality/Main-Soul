import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { cardSessionStatus } from '@/api/endpoints/guest';
import { toApiError } from '@/api/errors';
import { guestKeys } from '@/api/guest-queries';
import { useSession } from '@/auth/session-store';
import { useBookingDraft } from '@/booking/draft';
import { AppHeader, EmptyState, ErrorState, LoadingIndicator, PrimaryButton, SecondaryButton } from '@/components/ui';
import { useT } from '@/i18n';
import { colors, screenPadding, spacing } from '@/theme';
import { SignInPrompt } from './shared';

const POLL_MS = 3000;
const MAX_POLLS = 10;

/**
 * Where Paymob sends the guest back (soulhospitality://payment-result?order=…). The URL says nothing about the
 * outcome: the status comes from the server, which only the signed Paymob webhook can mark as paid.
 */
export function PaymentResult() {
  const { order } = useLocalSearchParams<{ order?: string }>();
  const router = useRouter();
  const t = useT();
  const qc = useQueryClient();
  const signedIn = useSession((s) => s.status === 'guest');
  const reset = useBookingDraft((s) => s.reset);
  const status = useQuery({
    queryKey: ['card-session', order],
    queryFn: () => cardSessionStatus(String(order)),
    enabled: signedIn && !!order,
    refetchInterval: (q) => (q.state.data?.status === 'pending' && q.state.dataUpdateCount < MAX_POLLS ? POLL_MS : false),
  });

  const polls = qc.getQueryState(['card-session', order])?.dataUpdateCount ?? 0;
  const paid = status.data?.status === 'paid';
  useEffect(() => {
    if (!paid) return;
    reset();
    qc.invalidateQueries({ queryKey: guestKeys.bookings });
  }, [paid, reset, qc]);

  const body = () => {
    if (!signedIn) return <SignInPrompt title={t('checkout.paymentChecking')} message={t('checkout.signInFirst')} />;
    if (!order) return <EmptyState icon="help-circle-outline" title={t('checkout.paymentPending')} />;
    if (status.error) return <ErrorState title={t('common.offlineError')} message={toApiError(status.error).message} onRetry={() => status.refetch()} />;
    const s = status.data?.status;
    if (s === 'paid') {
      return (
        <>
          <EmptyState icon="checkmark-circle-outline" title={t('checkout.paymentPaid')} message={t('checkout.paymentPaidBody')} />
          <PrimaryButton title={t('checkout.viewBookings')} onPress={() => router.replace('/guest/bookings')} />
        </>
      );
    }
    if (s === 'failed') {
      return (
        <>
          <EmptyState icon="close-circle-outline" title={t('checkout.paymentFailed')} message={t('checkout.paymentFailedBody')} />
          <PrimaryButton title={t('checkout.title')} onPress={() => router.replace('/guest/checkout')} />
        </>
      );
    }
    if (s === 'pending' && !status.isFetching && polls >= MAX_POLLS) {
      return (
        <>
          <EmptyState icon="time-outline" title={t('checkout.paymentPending')} message={t('checkout.paymentPendingBody')} />
          <SecondaryButton title={t('checkout.checkAgain')} onPress={() => status.refetch()} />
        </>
      );
    }
    return <LoadingIndicator label={t('checkout.paymentChecking')} />;
  };

  return (
    <View style={styles.root}>
      <AppHeader title={t('checkout.payment')} onBack={() => router.replace('/guest')} />
      <View style={styles.body}>{body()}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.page },
  body: { flex: 1, justifyContent: 'center', padding: screenPadding, gap: spacing.md },
});
