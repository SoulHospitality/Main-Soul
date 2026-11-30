import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ApiError } from '@/api/errors';
import { refreshStaffUser } from '@/auth/session-service';
import { useSession } from '@/auth/session-store';
import { AppHeader, AppText, EmptyState, ErrorState, Icon, StatusBadge, type IconName, type Tone } from '@/components/ui';
import { formatDate, formatMoney } from '@/i18n';
import { canOpenPage } from '@/pms/access';
import { useSocketStatus, retrySocket } from '@/realtime/socket';
import { colors, radii, sizes, spacing } from '@/theme';

/** Staff screens are in English (the web PMS is English); dates and money use the same formatters as the guest app. */
export const money = (n: number | string | null | undefined, currency?: string | null) => formatMoney(n, currency, 'en');
export const day = (iso: string | null | undefined) => formatDate(iso, 'en', { day: 'numeric', month: 'short' });
export const fullDay = (iso: string | null | undefined) => formatDate(iso, 'en');

export function timeAgo(ms: number | null | undefined, now = Date.now()): string {
  if (!ms) return '';
  const min = Math.round((now - Number(ms)) / 60_000);
  if (min < 1) return 'now';
  if (min < 60) return `${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h`;
  return new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short' }).format(new Date(Number(ms)));
}

export const label = (s: string | null | undefined) => (s ? s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ') : '');

/**
 * Reload the staff profile when the app comes back and every few minutes, so a change to someone's access on
 * the website reaches the app without a new build. Mounted once, in the staff layout.
 */
export function useStaffProfileRefresh() {
  const staff = useSession((s) => s.status === 'staff');
  useQuery({
    queryKey: ['staff', 'me'],
    queryFn: async () => {
      await refreshStaffUser();
      return Date.now();
    },
    enabled: staff,
    refetchInterval: 5 * 60_000,
    refetchOnWindowFocus: true,
    retry: false,
  });
}

/** A 403 means access changed: reload the profile so menus match what the server now allows. */
export function useRefreshOnForbidden(error: unknown) {
  const forbidden = error instanceof ApiError && error.kind === 'forbidden';
  useEffect(() => {
    if (forbidden) refreshStaffUser().catch(() => {});
  }, [forbidden]);
  return forbidden;
}

export function NoAccess({ what }: { what: string }) {
  return (
    <EmptyState icon="lock-closed-outline" title="No access" message={`Your account doesn't have access to ${what}. Ask your manager if you need it.`} />
  );
}

/**
 * Renders children only when the person may open one of `pages` (the website's own rules). Used on every staff
 * route, so typing a URL or opening a deep link can't show a page the menus hide. The staff profile is loaded
 * before any staff screen renders, so nothing restricted flashes; with no profile, access is closed.
 */
export function PageGate({ pages, what, children }: { pages: string[]; what: string; children: ReactNode }) {
  const allowed = useSession((s) => pages.some((p) => canOpenPage(s.staffUser, p)));
  if (!allowed) return <NoAccess what={what} />;
  return <>{children}</>;
}

export function StackScreen({ title, children, trailing }: { title: string; children: ReactNode; trailing?: ReactNode }) {
  const router = useRouter();
  return (
    <View style={styles.flex}>
      <AppHeader title={title} trailing={trailing} onBack={() => (router.canGoBack() ? router.back() : router.replace('/staff'))} />
      {children}
    </View>
  );
}

/** Error with retry; a 403 shows "No access" instead (and refreshes the profile). */
export function LoadError({ error, what, onRetry }: { error: unknown; what: string; onRetry: () => void }) {
  const forbidden = useRefreshOnForbidden(error);
  if (forbidden) return <NoAccess what={what} />;
  return <ErrorState title={`Couldn't load ${what}`} message={error instanceof Error ? error.message : undefined} onRetry={onRetry} />;
}

/** Grey placeholder rows while a list loads (keeps the layout stable). */
export function SkeletonRows({ count = 6 }: { count?: number }) {
  return (
    <View style={styles.skeletons} accessibilityLabel="Loading" accessibilityRole="progressbar">
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={styles.skeleton}>
          <View style={[styles.bar, { width: '60%' }]} />
          <View style={[styles.bar, styles.barThin, { width: '40%' }]} />
        </View>
      ))}
    </View>
  );
}

export function ListRow({
  title,
  subtitle,
  meta,
  badge,
  icon,
  unread,
  onPress,
  accessibilityLabel,
}: {
  title: string;
  subtitle?: string;
  meta?: string;
  badge?: { tone: Tone; label: string } | null;
  icon?: IconName;
  unread?: number;
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? [title, subtitle, badge?.label, unread ? `${unread} unread` : ''].filter(Boolean).join(', ')}
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      {icon ? <Icon name={icon} color={colors.primary} /> : null}
      <View style={styles.flex}>
        <View style={styles.rowTop}>
          <AppText variant={unread ? 'bodyStrong' : 'body'} numberOfLines={1} style={styles.flex}>
            {title}
          </AppText>
          {meta ? <AppText variant="caption">{meta}</AppText> : null}
        </View>
        {subtitle ? (
          <AppText variant="secondary" numberOfLines={2}>
            {subtitle}
          </AppText>
        ) : null}
        {badge || unread ? (
          <View style={styles.rowBadges}>
            {badge ? <StatusBadge tone={badge.tone} label={badge.label} /> : null}
            {unread ? <StatusBadge tone="info" label={`${unread} new`} /> : null}
          </View>
        ) : null}
      </View>
      {onPress ? <Icon name="chevron-forward" size={sizes.iconSm} color={colors.textSecondary} /> : null}
    </Pressable>
  );
}

export function Field({ name, value, selectable }: { name: string; value: string | number | null | undefined; selectable?: boolean }) {
  if (value === null || value === undefined || value === '') return null;
  return (
    <View style={styles.field}>
      <AppText variant="secondary">{name}</AppText>
      <AppText variant="body" selectable={selectable} style={styles.fieldValue}>
        {String(value)}
      </AppText>
    </View>
  );
}

/** The live-connection line: what's happening, and a way to reconnect when the retries have stopped. */
export function LiveStatus() {
  const status = useSocketStatus();
  const map: Record<typeof status, { tone: Tone; text: string }> = {
    live: { tone: 'success', text: 'Live updates on' },
    connecting: { tone: 'info', text: 'Connecting…' },
    offline: { tone: 'warning', text: 'Reconnecting… lists refresh every 30 s' },
    failed: { tone: 'danger', text: 'Live updates stopped' },
  };
  const m = map[status];
  return (
    <View style={styles.live}>
      <StatusBadge tone={m.tone} label={m.text} />
      {status === 'failed' ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Reconnect" onPress={retrySocket} hitSlop={spacing.xs} style={styles.reconnect}>
          <AppText variant="label" style={{ color: colors.primary }}>
            Reconnect
          </AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

export const RESERVATION_TONE: Record<string, Tone> = {
  confirmed: 'success',
  checked_in: 'info',
  checked_out: 'neutral',
  pending: 'warning',
  cancelled: 'danger',
};

export const PAYMENT_TONE: Record<string, Tone> = { paid: 'success', partial: 'warning', pending: 'warning' };

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: sizes.controlHeight,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surface,
  },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  rowBadges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xxs, marginTop: spacing.xxs },
  pressed: { backgroundColor: colors.surfaceSelected },
  skeletons: { gap: spacing.xs, paddingVertical: spacing.sm },
  skeleton: { backgroundColor: colors.surface, borderRadius: radii.md, padding: spacing.md, gap: spacing.xs },
  bar: { height: 14, borderRadius: radii.sm, backgroundColor: colors.surfaceMuted },
  barThin: { height: 10 },
  field: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md, paddingVertical: spacing.xxs },
  fieldValue: { flexShrink: 1, textAlign: 'right' },
  live: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  reconnect: { minHeight: sizes.touchTarget, justifyContent: 'center' },
});
