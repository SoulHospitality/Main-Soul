import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Image } from 'expo-image';
import { Pressable, StyleSheet, View } from 'react-native';
import { guestMe } from '@/api/endpoints/auth';
import { useGuestNotifications, useGuestPoints } from '@/api/guest-queries';
import type { PointsEntry } from '@/api/endpoints/guest';
import { useSession } from '@/auth/session-store';
import { signOut } from '@/auth/session-service';
import { Chip } from '@/components/guest';
import { AppText, Avatar, ConfirmationDialog, Icon, ScreenContainer, SecondaryButton, type IconName } from '@/components/ui';
import { useFormat, useI18n, useT } from '@/i18n';
import { useSiteT } from '@/i18n/site';
import { colors, radii, shadows, sizes, spacing } from '@/theme';
import { FormNotice } from '../auth/form';
import { Display } from '@/components/site/editorial';

export function GuestProfile() {
  const router = useRouter();
  const t = useT();
  const st = useSiteT();
  const { status, guestUser } = useSession();
  const { language, setLanguage, restartForDirection } = useI18n();
  const [confirming, setConfirming] = useState(false);
  const signedIn = status === 'guest' && !!guestUser;
  const me = useQuery({ queryKey: ['guest', 'me'], queryFn: guestMe, enabled: signedIn });
  const notifications = useGuestNotifications();
  const points = useGuestPoints();

  const settings = (
    <MenuGroup title={t('profile.settings')}>
      <View style={styles.langRow}>
        <View style={styles.menuIcon}>
          <Icon name="language-outline" size={sizes.iconSm} color={colors.primary} />
        </View>
        <AppText variant="bodyStrong" style={styles.flex}>
          {t('profile.language')}
        </AppText>
        <View style={styles.chips}>
          <Chip label="English" selected={language === 'en'} onPress={() => setLanguage('en')} />
          <Chip label="العربية" selected={language === 'ar'} onPress={() => setLanguage('ar')} />
        </View>
      </View>
      {restartForDirection ? (
        <View style={styles.notice}>
          <FormNotice tone="info" text={t('profile.rtlNote')} />
        </View>
      ) : null}
      <MenuRow icon="help-buoy-outline" label={t('profile.help')} onPress={() => router.navigate('/guest/support')} />
      <MenuRow icon="document-text-outline" label={st('legal.terms')} onPress={() => router.push({ pathname: '/guest/legal/[kind]', params: { kind: 'terms' } })} />
      <MenuRow icon="shield-checkmark-outline" label={st('legal.privacy')} onPress={() => router.push({ pathname: '/guest/legal/[kind]', params: { kind: 'privacy' } })} />
      <MenuRow icon="receipt-outline" label={st('legal.refund')} onPress={() => router.push({ pathname: '/guest/legal/[kind]', params: { kind: 'refund-policy' } })} />
    </MenuGroup>
  );

  if (!signedIn) {
    return (
      <ScreenContainer scroll>
        <View style={styles.band}>
          <View style={styles.logoBadge}>
            <Image source={require('../../../assets/images/brand/soul-logo.png')} style={styles.logo} contentFit="contain" accessibilityLabel="Soul Hospitality" />
          </View>
          <Display lead={t('profile.welcome')} size={34} color={colors.onBand} />
          <AppText variant="body" style={styles.onBandSoft}>
            {t('profile.welcomeBody')}
          </AppText>
          <View style={styles.bandActions}>
            <SecondaryButton title={t('common.signIn')} onPress={() => router.push('/sign-in')} style={styles.bandPrimary} />
            <Pressable accessibilityRole="button" onPress={() => router.push('/sign-up')} style={styles.bandLink}>
              <AppText variant="label" style={styles.onBand}>
                {t('common.createAccount')}
              </AppText>
            </Pressable>
          </View>
        </View>
        {settings}
      </ScreenContainer>
    );
  }

  const profile = me.data?.profile;
  const name = profile?.full_name || guestUser.user_metadata?.full_name || guestUser.email;
  return (
    <ScreenContainer scroll>
      <Display lead={t('profile.title')} size={44} />
      <View style={styles.band}>
        <View style={styles.identity}>
          <Avatar name={name} size={sizes.avatarLg} />
          <View style={styles.flex}>
            <AppText variant="heading" style={styles.onBand} numberOfLines={2}>
              {name}
            </AppText>
            <AppText variant="secondary" style={styles.onBandSoft} selectable numberOfLines={1}>
              {profile?.email || guestUser.email}
            </AppText>
          </View>
        </View>
        <View style={styles.bandStats}>
          {profile?.phone ? <BandStat label={t('profile.phone')} value={profile.phone} /> : null}
          <BandStat label={t('profile.points')} value={fmtPoints(points.data?.balance ?? Number(profile?.soul_points ?? 0))} />
        </View>
      </View>
      <PointsCard balance={points.data?.balance ?? Number(profile?.soul_points ?? 0)} value={points.data?.value_egp ?? 0} history={points.data?.history ?? []} />
      <MenuGroup title={t('profile.account')}>
        <MenuRow icon="calendar-outline" label={t('profile.myBookings')} onPress={() => router.navigate('/guest/bookings')} />
        <MenuRow icon="heart-outline" label={t('profile.wishlist')} onPress={() => router.push('/guest/wishlist')} />
        <MenuRow
          icon="notifications-outline"
          label={t('profile.notifications')}
          badge={notifications.data?.unread}
          onPress={() => router.push('/guest/notifications')}
        />
      </MenuGroup>
      {settings}
      <AppText variant="caption">{t('profile.editNote')}</AppText>
      <SecondaryButton title={t('common.signOut')} icon="log-out-outline" onPress={() => setConfirming(true)} />
      <Pressable accessibilityRole="button" onPress={() => router.push('/guest/delete-account')} style={styles.staff}>
        <Icon name="trash-outline" size={sizes.iconSm} color={colors.danger} />
        <AppText variant="label" style={{ color: colors.danger }}>
          {st('deleteAccount.title')}
        </AppText>
      </Pressable>
      <ConfirmationDialog
        visible={confirming}
        title={t('profile.signOutTitle')}
        message={t('profile.signOutBody')}
        confirmLabel={t('common.signOut')}
        cancelLabel={t('common.cancel')}
        onConfirm={async () => {
          setConfirming(false);
          await signOut('manual');
        }}
        onCancel={() => setConfirming(false)}
      />
    </ScreenContainer>
  );
}

const fmtPoints = (n: number) => Math.round(Number(n) || 0).toLocaleString('en-US');

const REASONS = ['stay_checkout', 'reservation_accepted', 'redeem', 'redeem_refund'] as const;

function PointsCard({ balance, value, history }: { balance: number; value: number; history: PointsEntry[] }) {
  const t = useT();
  const f = useFormat();
  return (
    <View style={styles.group}>
      <AppText variant="overline" style={styles.groupTitle}>
        {t('profile.pointsTitle')}
      </AppText>
      <View style={[styles.groupCard, styles.pointsCard]}>
        <View style={styles.pointsHead}>
          <View style={styles.menuIcon}>
            <Icon name="sparkles-outline" size={sizes.iconSm} color={colors.primary} />
          </View>
          <View style={styles.flex}>
            <AppText variant="title" selectable style={styles.tabular}>
              {fmtPoints(balance)}
            </AppText>
            {value > 0 ? (
              <AppText variant="secondary" style={{ color: colors.success }}>
                {t('profile.pointsWorth', { amount: f.money(value) })}
              </AppText>
            ) : null}
          </View>
        </View>
        <AppText variant="secondary">{t('profile.pointsBody')}</AppText>
        <AppText variant="bodyStrong">{t('profile.pointsHistory')}</AppText>
        {history.length ? (
          history.slice(0, 10).map((h) => (
            <View key={h.id} style={styles.pointsRow}>
              <View style={styles.flex}>
                <AppText variant="body">
                  {t(`profile.pointsReason.${(REASONS as readonly string[]).includes(h.reason) ? h.reason : 'other'}` as 'profile.pointsReason.other')}
                </AppText>
                <AppText variant="caption" numberOfLines={1}>
                  {[h.listing_title, f.date(h.created_at)].filter(Boolean).join(' · ')}
                </AppText>
              </View>
              <AppText variant="bodyStrong" style={[styles.tabular, { color: h.points < 0 ? colors.danger : colors.success }]}>
                {h.points > 0 ? '+' : ''}
                {fmtPoints(h.points)}
              </AppText>
            </View>
          ))
        ) : (
          <AppText variant="secondary">{t('profile.pointsEmpty')}</AppText>
        )}
      </View>
    </View>
  );
}

function BandStat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.bandStat}>
      <AppText variant="overline" style={styles.onBandSoft}>
        {label}
      </AppText>
      <AppText variant="bodyStrong" style={styles.onBand} selectable>
        {value}
      </AppText>
    </View>
  );
}

function MenuGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.group}>
      <AppText variant="overline" style={styles.groupTitle}>
        {title}
      </AppText>
      <View style={styles.groupCard}>{children}</View>
    </View>
  );
}

function MenuRow({ icon, label, onPress, badge }: { icon: IconName; label: string; onPress: () => void; badge?: number }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={badge ? `${label}, ${badge}` : label} onPress={onPress} style={({ pressed }) => [styles.menuRow, pressed && styles.pressed]}>
      <View style={styles.menuIcon}>
        <Icon name={icon} size={sizes.iconSm} color={colors.primary} />
      </View>
      <AppText variant="bodyStrong" style={styles.flex}>
        {label}
      </AppText>
      {badge ? (
        <View style={styles.badge}>
          <AppText variant="caption" style={styles.badgeText}>
            {badge > 99 ? '99+' : badge}
          </AppText>
        </View>
      ) : null}
      <Icon name="chevron-forward" size={sizes.iconSm} color={colors.textSecondary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  tabular: { fontVariant: ['tabular-nums'] },
  pointsCard: { padding: spacing.md, gap: spacing.sm },
  pointsHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  pointsRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xs, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  badge: {
    minWidth: 22,
    height: 22,
    paddingHorizontal: spacing.xxs,
    borderRadius: radii.full,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: colors.surface, fontVariant: ['tabular-nums'] },
  band: { backgroundColor: colors.band, borderRadius: radii.lg, padding: spacing.lg, gap: spacing.sm },
  onBand: { color: colors.onBand },
  onBandSoft: { color: colors.onBandSoft },
  logoBadge: { width: 56, height: 56, borderRadius: radii.full, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.xxs },
  logo: { width: 36, height: 36 },
  bandActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginTop: spacing.xs },
  bandPrimary: { flex: 1, borderWidth: 0 },
  bandLink: { minHeight: sizes.touchTarget, justifyContent: 'center', paddingHorizontal: spacing.xs },
  identity: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  bandStats: { flexDirection: 'row', gap: spacing.xl, paddingTop: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.2)' },
  bandStat: { gap: 2 },
  group: { gap: spacing.xs },
  groupTitle: { paddingHorizontal: spacing.xxs },
  groupCard: { backgroundColor: colors.surface, borderRadius: radii.lg, overflow: 'hidden', boxShadow: shadows.card },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: sizes.controlHeight + 4, paddingHorizontal: spacing.md },
  langRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: sizes.controlHeight + 4, paddingHorizontal: spacing.md, flexWrap: 'wrap', paddingVertical: spacing.xs, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  menuIcon: { width: 34, height: 34, borderRadius: radii.md, backgroundColor: colors.surfaceSelected, alignItems: 'center', justifyContent: 'center' },
  chips: { flexDirection: 'row', gap: spacing.xs },
  notice: { paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
  pressed: { backgroundColor: colors.surfaceMuted },
  staff: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: sizes.touchTarget, paddingVertical: spacing.xs, marginTop: spacing.md },
});
