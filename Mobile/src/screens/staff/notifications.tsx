import { useRouter } from 'expo-router';
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { PageHead, PmsButton } from '@/components/pms/kit';
import { AppText, EmptyState, Icon } from '@/components/ui';
import { notificationHref, notificationIcon, useMarkNotifications, useStaffNotifications } from '@/pms/notifications';
import { pmsColors, pmsFonts, usePmsTheme } from '@/theme/pms';
import { LoadError, SkeletonRows, StackScreen } from './shared';

const when = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo' }).format(new Date(iso));

/** The website PMS bell as a page: newest first, unread marked, tap to open what it's about. */
export function StaffNotifications() {
  const router = useRouter();
  const theme = usePmsTheme();
  const q = useStaffNotifications();
  const mark = useMarkNotifications();
  const items = q.data?.notifications ?? [];
  return (
    <StackScreen title="Notifications">
      <FlatList
        data={items}
        keyExtractor={(n) => String(n.id)}
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={theme.accent} />}
        ListHeaderComponent={
          <PageHead title="Notifications" subtitle={q.data ? `${q.data.unreadCount} unread` : undefined}>
            {q.data?.unreadCount ? <PmsButton title="Mark all read" icon="checkmark-done-outline" variant="secondary" onPress={() => mark.mutate('all')} /> : null}
          </PageHead>
        }
        ItemSeparatorComponent={() => <View style={styles.sep} />}
        ListEmptyComponent={q.isLoading ? <SkeletonRows /> : q.error ? <LoadError error={q.error} what="notifications" onRetry={() => void q.refetch()} /> : <EmptyState icon="notifications-off-outline" title="No notifications yet" />}
        renderItem={({ item }) => {
          const unread = !item.is_read;
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${unread ? 'Unread: ' : ''}${item.title}. ${item.message}`}
              onPress={() => {
                if (unread) mark.mutate(item.id);
                router.push(notificationHref(item));
              }}
              style={({ pressed }) => [styles.row, unread && { backgroundColor: theme.accentSoft }, pressed && styles.pressed]}
            >
              <View style={styles.icon}>
                <Icon name={notificationIcon(item)} size={18} color={pmsColors.ink} />
              </View>
              <View style={styles.flex}>
                <AppText style={styles.title} numberOfLines={2}>
                  {item.title}
                </AppText>
                <AppText style={styles.message} numberOfLines={3}>
                  {item.message}
                </AppText>
                <AppText style={styles.time}>{when(item.created_at)}</AppText>
              </View>
              {unread ? <View style={[styles.dot, { backgroundColor: theme.accent }]} /> : null}
            </Pressable>
          );
        }}
      />
    </StackScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { padding: 16, paddingBottom: 48, gap: 0 },
  sep: { height: 8 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: pmsColors.line, backgroundColor: pmsColors.card },
  pressed: { opacity: 0.85 },
  icon: { width: 36, height: 36, borderRadius: 10, backgroundColor: 'rgba(22,61,104,0.06)', alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: pmsFonts.semibold, fontSize: 14, color: pmsColors.ink },
  message: { fontFamily: pmsFonts.regular, fontSize: 13, lineHeight: 18, color: pmsColors.muted, marginTop: 2 },
  time: { fontFamily: pmsFonts.regular, fontSize: 11, color: pmsColors.muted, marginTop: 6 },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 6 },
});
