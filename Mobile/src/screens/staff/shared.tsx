import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { createContext, use, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ApiError } from '@/api/errors';
import { refreshStaffUser } from '@/auth/session-service';
import { useSession } from '@/auth/session-store';
import { Pulse } from '@/components/motion';
import { AppHeader, AppText, Avatar, EmptyState, ErrorState, Icon, StatusBadge, type IconName, type Tone } from '@/components/ui';
import { PmsStatus } from '@/components/pms/kit';
import { formatDate, formatMoney } from '@/i18n';
import { canOpenPage } from '@/pms/access';
import { useSocketStatus, retrySocket } from '@/realtime/socket';
import { colors, radii, shadows, sizes, spacing } from '@/theme';
import { pmsColors, pmsFonts } from '@/theme/pms';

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

/** A 403 means access changed; the query cache reloads the profile (query-client.ts setForbiddenHandler). */
export function useRefreshOnForbidden(error: unknown) {
  return error instanceof ApiError && error.kind === 'forbidden';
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

/** True when a page is shown as a bottom tab (no back arrow there). */
export const InTabContext = createContext(false);

export function StackScreen({ title, children, trailing }: { title: string; children: ReactNode; trailing?: ReactNode }) {
  const router = useRouter();
  const inTab = use(InTabContext);
  return (
    <View style={styles.flex}>
      {inTab ? (
        <View style={styles.tabHead}>
          <AppText accessibilityRole="header" style={styles.tabTitle}>
            {title}
          </AppText>
          {trailing}
        </View>
      ) : (
        <AppHeader title={title} trailing={trailing} onBack={() => (router.canGoBack() ? router.back() : router.replace('/staff'))} />
      )}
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

/** Placeholder rows shaped like real ones while a list loads (keeps the layout stable). */
export function SkeletonRows({ count = 6 }: { count?: number }) {
  return (
    <View style={styles.skeletons} accessibilityLabel="Loading" accessibilityRole="progressbar">
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={styles.skeleton}>
          <Pulse style={styles.skelAvatar} />
          <View style={styles.flex}>
            <Pulse style={[styles.bar, { width: '55%' }]} />
            <Pulse style={[styles.bar, styles.barThin, { width: '80%' }]} />
          </View>
        </View>
      ))}
    </View>
  );
}

/** Space between rows in staff lists (rows are their own cards). */
export function RowGap() {
  return <View style={{ height: spacing.xs + 2 }} />;
}

/**
 * One record in a staff list: a card with a leading avatar (people) or icon tile (things), a bold title with the
 * time or number on the right, one or two lines of detail, and status badges underneath.
 */
export function ListRow({
  title,
  subtitle,
  meta,
  badge,
  icon,
  avatar,
  avatarBadge,
  unread,
  onPress,
  accessibilityLabel,
  pmsBadge = false,
  tags,
}: {
  title: string;
  subtitle?: string;
  meta?: string;
  badge?: { tone: Tone; label: string } | null;
  icon?: IconName;
  /** A person's name: shows their initials on a stable colour. */
  avatar?: string;
  /** A small icon on the avatar's corner (the chat channel). */
  avatarBadge?: IconName;
  unread?: number;
  onPress?: () => void;
  accessibilityLabel?: string;
  /** Show the badge as a PMS status capsule (dot + tint) instead of the app badge. */
  pmsBadge?: boolean;
  /** Short labels right under the title (for a chat: channel, who they are, lead status). */
  tags?: { tone: Tone; label: string }[];
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? [title, ...(tags ?? []).map((t) => t.label), subtitle, badge?.label, unread ? `${unread} unread` : ''].filter(Boolean).join(', ')}
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      {avatar ? (
        <View>
          <Avatar name={avatar} size={sizes.avatar - 4} />
          {avatarBadge ? (
            <View style={styles.avatarBadge}>
              <Icon name={avatarBadge} size={11} color={colors.onPrimary} />
            </View>
          ) : null}
        </View>
      ) : icon ? (
        <View style={styles.iconTile}>
          <Icon name={icon} size={sizes.iconSm} color={colors.primary} />
        </View>
      ) : null}
      <View style={styles.flex}>
        <View style={styles.rowTop}>
          <AppText variant="bodyStrong" numberOfLines={1} style={styles.flex}>
            {title}
          </AppText>
          {meta ? (
            <AppText variant="caption" style={unread ? styles.metaUnread : undefined}>
              {meta}
            </AppText>
          ) : null}
        </View>
        {tags?.length ? (
          <View style={styles.rowTags}>
            {tags.map((t) => (
              <PmsStatus key={t.label} tone={t.tone} label={t.label} />
            ))}
          </View>
        ) : null}
        {subtitle ? (
          <AppText variant="meta" numberOfLines={2}>
            {subtitle}
          </AppText>
        ) : null}
        {badge || unread ? (
          <View style={styles.rowBadges}>
            {badge ? pmsBadge ? <PmsStatus tone={badge.tone} label={badge.label} /> : <StatusBadge tone={badge.tone} label={badge.label} /> : null}
            {unread ? (
              <View style={styles.unread}>
                <AppText variant="caption" style={styles.unreadText}>
                  {unread} new
                </AppText>
              </View>
            ) : null}
          </View>
        ) : null}
      </View>
      {onPress ? (
        <View style={styles.chevron}>
          <Icon name="chevron-forward" size={16} color={colors.placeholder} />
        </View>
      ) : null}
    </Pressable>
  );
}

// Staff pages use the website PMS pill tabs.
export { PillTabs as Segmented } from '@/components/pms/kit';

/** The top of a staff tab: a large title, a short line under it, and optional actions on the right. */
export function StaffHeader({ title, subtitle, right }: { title: string; subtitle?: string; right?: ReactNode }) {
  return (
    <View style={styles.header}>
      <View style={styles.flex}>
        <AppText variant="title" accessibilityRole="header" style={styles.headerTitle}>
          {title}
        </AppText>
        {subtitle ? <AppText variant="meta">{subtitle}</AppText> : null}
      </View>
      {right}
    </View>
  );
}

/** A label/value line inside a detail card; lines are separated by hairlines. */
export function Field({ name, value, selectable }: { name: string; value: string | number | null | undefined; selectable?: boolean }) {
  if (value === null || value === undefined || value === '') return null;
  return (
    <View style={styles.field}>
      <AppText variant="meta" style={styles.fieldName}>
        {name}
      </AppText>
      <AppText variant="label" selectable={selectable} style={styles.fieldValue}>
        {String(value)}
      </AppText>
    </View>
  );
}

/**
 * The top of a stay: guest, unit, the dates as check-in → nights → check-out on the navy band, and status badges.
 * Used by bookings and by the operations check-in / check-out pages, so a stay always looks the same.
 */
export function StayHero({
  name,
  place,
  checkIn,
  checkOut,
  nights,
  badges = [],
}: {
  name: string;
  place?: string | null;
  checkIn: string;
  checkOut: string;
  nights?: number | null;
  badges?: { tone: Tone; label: string }[];
}) {
  const fmt = (iso: string) => {
    const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
    const date = new Date(Date.UTC(y!, (m || 1) - 1, d || 1));
    return {
      day: new Intl.DateTimeFormat('en-GB', { day: 'numeric', timeZone: 'UTC' }).format(date),
      month: new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' }).format(date),
      weekday: new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' }).format(date),
    };
  };
  const a = fmt(checkIn);
  const b = fmt(checkOut);
  return (
    <View style={styles.hero}>
      <View style={styles.heroTop}>
        <Avatar name={name} />
        <View style={styles.flex}>
          <AppText variant="heading" style={styles.onBand} selectable numberOfLines={2}>
            {name}
          </AppText>
          {place ? (
            <AppText variant="meta" style={styles.onBandSoft} numberOfLines={1}>
              {place}
            </AppText>
          ) : null}
        </View>
      </View>
      <View style={styles.dates} accessible accessibilityLabel={`Check-in ${fullDay(checkIn)}, check-out ${fullDay(checkOut)}${nights ? `, ${nights} nights` : ''}`}>
        <View style={styles.dateBlock}>
          <AppText variant="overline" style={styles.onBandSoft}>
            Check-in
          </AppText>
          <AppText variant="stat" style={styles.onBand}>
            {a.day} {a.month}
          </AppText>
          <AppText variant="caption" style={styles.onBandSoft}>
            {a.weekday}
          </AppText>
        </View>
        <View style={styles.nights}>
          <View style={styles.nightsLine} />
          {nights ? (
            <AppText variant="caption" style={styles.nightsText}>
              {nights === 1 ? '1 night' : `${nights} nights`}
            </AppText>
          ) : null}
          <View style={styles.nightsLine} />
        </View>
        <View style={[styles.dateBlock, styles.dateRight]}>
          <AppText variant="overline" style={styles.onBandSoft}>
            Check-out
          </AppText>
          <AppText variant="stat" style={styles.onBand}>
            {b.day} {b.month}
          </AppText>
          <AppText variant="caption" style={styles.onBandSoft}>
            {b.weekday}
          </AppText>
        </View>
      </View>
      {badges.length ? (
        <View style={styles.heroBadges}>
          {badges.map((x) => (
            <StatusBadge key={x.label} tone={x.tone} label={x.label} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** Money side by side (Total · Paid · To collect). Amounts come from the server; nothing is worked out here. */
export function MoneyStrip({ items }: { items: { label: string; value: string; tone?: 'warning' | 'success' }[] }) {
  return (
    <View style={styles.money}>
      {items.map((it, i) => (
        <View key={it.label} style={[styles.moneyItem, i > 0 && styles.moneyDivider]} accessible accessibilityLabel={`${it.label}: ${it.value}`}>
          <AppText variant="meta">{it.label}</AppText>
          <AppText variant="bodyStrong" style={it.tone === 'warning' ? { color: colors.warning } : it.tone === 'success' ? { color: colors.success } : undefined} numberOfLines={1}>
            {it.value}
          </AppText>
        </View>
      ))}
    </View>
  );
}

/** The live-connection line: quiet when live, clear when not, with a way to reconnect when retries stopped. */
export function LiveStatus() {
  const status = useSocketStatus();
  const map: Record<typeof status, { color: string; text: string }> = {
    live: { color: colors.success, text: 'Live' },
    connecting: { color: colors.textSecondary, text: 'Connecting…' },
    offline: { color: colors.warning, text: 'Reconnecting · lists refresh every 30 s' },
    failed: { color: colors.danger, text: 'Live updates stopped' },
  };
  const m = map[status];
  return (
    <View style={styles.live} accessibilityRole="text" accessibilityLabel={m.text}>
      <View style={[styles.liveDot, { backgroundColor: m.color }]} />
      <AppText variant="caption" style={{ color: m.color }}>
        {m.text}
      </AppText>
      {status === 'failed' ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Reconnect" onPress={retrySocket} hitSlop={spacing.sm} style={styles.reconnect}>
          <AppText variant="caption" style={{ color: colors.primary }}>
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
  tabHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 14, paddingBottom: 4 },
  tabTitle: { fontFamily: pmsFonts.semibold, fontSize: 23, lineHeight: 27, letterSpacing: -0.35, color: pmsColors.ink },
  flex: { flex: 1 },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    minHeight: 64,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md - 2,
    backgroundColor: pmsColors.card,
    borderWidth: 1,
    borderColor: pmsColors.line,
    borderRadius: 16,
    borderCurve: 'continuous',
    boxShadow: '0 10px 32px rgba(40,63,94,0.04)',
  },
  chevron: { alignSelf: 'center' },
  avatarBadge: {
    position: 'absolute',
    right: -3,
    bottom: -3,
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: colors.surface,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  rowBadges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xxs, marginTop: spacing.xxs + 2 },
  rowTags: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xxs, marginTop: spacing.xxs, marginBottom: spacing.xxs },
  pressed: { backgroundColor: colors.surfaceSelected },
  iconTile: { width: sizes.avatar - 4, height: sizes.avatar - 4, borderRadius: radii.md, backgroundColor: colors.surfaceSelected, alignItems: 'center', justifyContent: 'center' },
  metaUnread: { color: colors.primary },
  unread: { backgroundColor: colors.primary, borderRadius: radii.full, paddingHorizontal: spacing.xs, paddingVertical: 2 },
  unreadText: { color: colors.onPrimary },
  skeletons: { gap: spacing.xs + 2, paddingVertical: spacing.xs },
  skeleton: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.surface, borderRadius: radii.lg, padding: spacing.md - 2 },
  skelAvatar: { width: sizes.avatar - 4, height: sizes.avatar - 4, borderRadius: radii.full, backgroundColor: colors.surfaceMuted },
  bar: { height: 12, borderRadius: radii.sm, backgroundColor: colors.surfaceMuted, marginVertical: 3 },
  barThin: { height: 10 },
  header: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm, paddingTop: spacing.sm, paddingBottom: spacing.xs },
  headerTitle: { fontFamily: pmsFonts.semibold, fontSize: 23, lineHeight: 27, letterSpacing: -0.35, color: pmsColors.ink },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    minHeight: 40,
    paddingVertical: spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  fieldName: { flexShrink: 0 },
  fieldValue: { flexShrink: 1, textAlign: 'right' },
  live: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  hero: { gap: spacing.md, padding: spacing.md, borderRadius: radii.lg + 4, borderCurve: 'continuous', backgroundColor: colors.band },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  onBand: { color: colors.onBand },
  onBandSoft: { color: colors.onBandSoft },
  dates: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, padding: spacing.sm, borderRadius: radii.md, backgroundColor: 'rgba(255,255,255,0.08)' },
  dateBlock: { gap: 1 },
  dateRight: { alignItems: 'flex-end' },
  nights: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.xxs },
  nightsLine: { flex: 1, height: 1, backgroundColor: 'rgba(255,255,255,0.25)' },
  nightsText: { color: colors.onBand, paddingHorizontal: spacing.xs, paddingVertical: 2, borderRadius: radii.full, backgroundColor: 'rgba(255,255,255,0.14)' },
  heroBadges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xxs },
  money: { flexDirection: 'row', backgroundColor: colors.surface, borderRadius: radii.lg, borderCurve: 'continuous', boxShadow: shadows.card, paddingVertical: spacing.sm },
  moneyItem: { flex: 1, paddingHorizontal: spacing.sm, gap: 2 },
  moneyDivider: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.border },
  liveDot: { width: 7, height: 7, borderRadius: 4 },
  reconnect: { marginLeft: spacing.xs },
});
