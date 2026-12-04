import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { toApiError } from '@/api/errors';
import type { GuestNotification } from '@/api/endpoints/guest';
import { useGuestNotifications, useMarkGuestNotificationsRead } from '@/api/guest-queries';
import { useSession } from '@/auth/session-store';
import { AppHeader, AppText, EmptyState, ErrorState, Icon, LoadingIndicator, type IconName } from '@/components/ui';
import { useT } from '@/i18n';
import { colors, radii, screenPadding, sizes, spacing } from '@/theme';
import { SignInPrompt } from './shared';

const ICONS: Record<string, IconName> = {
  booking_on_hold: 'time-outline',
  booking_booked: 'checkmark-circle-outline',
  booking_confirmed: 'checkmark-circle-outline',
  booking_rejected: 'close-circle-outline',
  payment_received: 'card-outline',
  checkin_reminder: 'key-outline',
  checkout_reminder: 'exit-outline',
  housekeeping_update: 'sparkles-outline',
  chat_reply: 'chatbubble-ellipses-outline',
};

function when(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

/** The signed-in guest's notifications: bookings, payments, stay reminders, housekeeping and chat replies. */
export function GuestNotifications() {
  const router = useRouter();
  const t = useT();
  const signedIn = useSession((s) => s.status === 'guest');
  const list = useGuestNotifications();
  const markRead = useMarkGuestNotificationsRead();
  const unread = list.data?.unread ?? 0;
  const back = () => (router.canGoBack() ? router.back() : router.replace('/guest/profile'));

  // Opening the list reads everything in it (the unread dots stay until the next refresh).
  useEffect(() => {
    if (unread > 0 && !markRead.isPending) markRead.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unread]);

  const open = (n: GuestNotification) => {
    if (n.type === 'chat_reply') router.push('/guest/chat');
    else if (n.booking_id) router.push({ pathname: '/guest/booking/[id]', params: { id: n.booking_id } });
  };

  return (
    <View style={styles.root}>
      <AppHeader title={t('notifications.title')} onBack={back} />
      {!signedIn ? (
        <View style={styles.pad}>
          <SignInPrompt title={t('notifications.title')} message={t('notifications.signIn')} />
        </View>
      ) : (
        <FlatList
          data={list.data?.items ?? []}
          keyExtractor={(n) => String(n.id)}
          contentContainerStyle={styles.list}
          ItemSeparatorComponent={() => <View style={{ height: spacing.sm }} />}
          refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} tintColor={colors.primary} />}
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${item.read_at ? '' : `${t('notifications.unread')}. `}${item.title}. ${item.body}`}
              onPress={() => open(item)}
              style={({ pressed }) => [styles.row, !item.read_at && styles.unread, pressed && styles.pressed]}
            >
              <View style={styles.icon}>
                <Icon name={ICONS[item.type] ?? 'notifications-outline'} size={sizes.iconSm} color={colors.primary} />
              </View>
              <View style={styles.flex}>
                <AppText variant="bodyStrong">{item.title}</AppText>
                <AppText variant="secondary" selectable>
                  {item.body}
                </AppText>
                <AppText variant="caption">{when(item.created_at)}</AppText>
              </View>
              {!item.read_at ? <View style={styles.dot} /> : null}
            </Pressable>
          )}
          ListEmptyComponent={
            list.isLoading ? (
              <LoadingIndicator label={t('common.loading')} />
            ) : list.error ? (
              <ErrorState title={t('common.offlineError')} message={toApiError(list.error).message} onRetry={() => list.refetch()} />
            ) : (
              <EmptyState icon="notifications-outline" title={t('notifications.emptyTitle')} message={t('notifications.emptyBody')} />
            )
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.page },
  pad: { flex: 1, padding: screenPadding },
  list: { padding: screenPadding, paddingBottom: spacing.xxxl, flexGrow: 1 },
  flex: { flex: 1, gap: spacing.xxs },
  row: {
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'flex-start',
    padding: spacing.md,
    borderRadius: radii.md,
    borderCurve: 'continuous',
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  unread: { backgroundColor: colors.surfaceSelected },
  pressed: { opacity: 0.7 },
  icon: { width: 36, height: 36, borderRadius: radii.full, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceMuted },
  dot: { width: 10, height: 10, borderRadius: radii.full, backgroundColor: colors.primary, marginTop: spacing.xs },
});
