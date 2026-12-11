import { Redirect, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSession } from '@/auth/session-store';
import { signOut } from '@/auth/session-service';
import { AppHeader, AppText, Avatar, ConfirmationDialog, EmptyState, Icon, ScreenContainer } from '@/components/ui';
import { ROLE_LABELS } from '@pms/permissions';
import { StaffHeader } from './shared';
import { MOBILE_MODULES, modulePages, moreModules, type ModuleKey } from '@/pms/access';
import { colors, radii, shadows, sizes, spacing } from '@/theme';

/** Every module's screen; old /staff/module/<key> links redirect here. */
const MODULE_SCREENS: Record<ModuleKey, Href> = {
  dashboard: '/staff',
  inbox: '/staff/inbox',
  bookings: '/staff/bookings',
  operations: '/staff/operations',
  crm: '/staff/section/crm',
  inventory: '/staff/section/inventory',
  promo_codes: '/staff/promo',
  hr: '/staff/hr',
  management: '/staff/section/management',
};

export function StaffMore() {
  const router = useRouter();
  const user = useSession((s) => s.staffUser);
  const [confirming, setConfirming] = useState(false);
  const modules = moreModules(user);
  return (
    <ScreenContainer scroll edges={['left', 'right']}>
      <StaffHeader title="More" />
      <View style={styles.profile}>
        <Avatar name={user?.full_name || user?.username || 'Staff'} size={sizes.avatarLg - 8} />
        <View style={styles.flex}>
          <AppText variant="heading" numberOfLines={1}>
            {user?.full_name || user?.username}
          </AppText>
          <AppText variant="meta" numberOfLines={1} selectable>
            {[(ROLE_LABELS as Record<string, string>)[user?.role ?? ''] ?? user?.role, user?.staff_code].filter(Boolean).join(' · ')}
          </AppText>
          {user?.email ? (
            <AppText variant="meta" numberOfLines={1} selectable>
              {user.email}
            </AppText>
          ) : null}
        </View>
      </View>
      {modules.length ? (
        <View style={styles.group}>
          {modules.map((m, i) => (
            <Pressable
              key={m.key}
              accessibilityRole="button"
              accessibilityLabel={m.label}
              onPress={() => router.push(MODULE_SCREENS[m.key])}
              style={({ pressed }) => [styles.item, i > 0 && styles.divider, pressed && styles.pressed]}
            >
              <View style={styles.iconTile}>
                <Icon name={m.icon} size={sizes.iconSm} color={colors.primary} />
              </View>
              <AppText variant="bodyStrong" style={styles.flex}>
                {m.label}
              </AppText>
              <Icon name="chevron-forward" size={sizes.iconSm} color={colors.textSecondary} />
            </Pressable>
          ))}
        </View>
      ) : null}
      <View style={styles.group}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Sign out"
          onPress={() => setConfirming(true)}
          style={({ pressed }) => [styles.item, pressed && styles.pressed]}
        >
          <View style={[styles.iconTile, { backgroundColor: colors.dangerTint }]}>
            <Icon name="log-out-outline" size={sizes.iconSm} color={colors.danger} />
          </View>
          <AppText variant="bodyStrong" style={[styles.flex, { color: colors.danger }]}>
            Sign out
          </AppText>
        </Pressable>
      </View>
      <ConfirmationDialog
        visible={confirming}
        title="Sign out?"
        message="You'll need your password to sign in again."
        confirmLabel="Sign out"
        destructive
        onConfirm={async () => {
          setConfirming(false);
          await signOut('manual');
        }}
        onCancel={() => setConfirming(false)}
      />
    </ScreenContainer>
  );
}

export function StaffModule() {
  const router = useRouter();
  const { key } = useLocalSearchParams<{ key: string }>();
  const user = useSession((s) => s.staffUser);
  const mod = MOBILE_MODULES.find((m) => m.key === key);
  const allowed = !!mod && modulePages(user, mod.key).length > 0;
  if (mod && allowed) return <Redirect href={MODULE_SCREENS[mod.key]} />;
  return (
    <>
      <AppHeader title={mod?.label ?? 'Not found'} onBack={() => (router.canGoBack() ? router.back() : router.replace('/staff/more'))} />
      <ScreenContainer edges={['left', 'right', 'bottom']}>
        {!mod ? (
          <EmptyState icon="help-circle-outline" title="This page doesn't exist" />
        ) : (
          <EmptyState icon="lock-closed-outline" title="No access" message={`Your account doesn't have access to ${mod.label}. Ask your manager if you need it.`} />
        )}
      </ScreenContainer>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  group: { backgroundColor: colors.surface, borderRadius: radii.lg, borderCurve: 'continuous', overflow: 'hidden', boxShadow: shadows.card },
  profile: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md, borderRadius: radii.lg, borderCurve: 'continuous', backgroundColor: colors.surface, boxShadow: shadows.card },
  iconTile: { width: 34, height: 34, borderRadius: radii.md, backgroundColor: colors.surfaceSelected, alignItems: 'center', justifyContent: 'center' },
  item: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: sizes.controlHeight, paddingHorizontal: spacing.md },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  pressed: { backgroundColor: colors.surfaceSelected },
  signOut: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: sizes.touchTarget, marginTop: spacing.xs },
});

export { StaffBooking, StaffBookings } from './bookings';
export { StaffCrm, StaffLead } from './crm';
export { StaffDashboard } from './dashboard';
export { StaffConversation, StaffInbox } from './inbox';
export { StaffInventory, StaffUnit } from './inventory';
export { StaffMail, StaffMailCompose, StaffMailMessage, StaffMailSettings } from './mail';
export { StaffEmployee, StaffHr, StaffHrSection } from './hr';
export { StaffOperations, StaffOpsItem } from './operations';
export { StaffPromoCode, StaffPromoCodes } from './promo';
export { StaffRecord, StaffRecords, StaffSection } from './records';
export { StaffSchedule } from './schedule';
export { useStaffProfileRefresh } from './shared';
export { StaffNewReservation } from './new-reservation';
export { StaffClock } from './clock';
export { StaffNotifications } from './notifications';
export { StaffUserDetail, StaffUsers } from './users';
export { StaffJobs } from './jobs';
export { StaffOwnerStatement } from './owner-statement';
