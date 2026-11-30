import { Redirect, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSession } from '@/auth/session-store';
import { signOut } from '@/auth/session-service';
import { AppHeader, AppText, Card, ConfirmationDialog, EmptyState, Icon, ScreenContainer } from '@/components/ui';
import { MOBILE_MODULES, modulePages, moreModules, type ModuleKey } from '@/pms/access';
import { colors, radii, sizes, spacing } from '@/theme';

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
};

export function StaffMore() {
  const router = useRouter();
  const user = useSession((s) => s.staffUser);
  const [confirming, setConfirming] = useState(false);
  const modules = moreModules(user);
  return (
    <ScreenContainer scroll>
      <AppText variant="title" accessibilityRole="header">
        More
      </AppText>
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
              <Icon name={m.icon} color={colors.primary} />
              <AppText variant="bodyStrong" style={styles.flex}>
                {m.label}
              </AppText>
              <Icon name="chevron-forward" size={sizes.iconSm} color={colors.textSecondary} />
            </Pressable>
          ))}
        </View>
      ) : null}
      <Card>
        <AppText variant="bodyStrong">{user?.full_name || user?.username}</AppText>
        <AppText variant="secondary" selectable>
          {user?.email || user?.staff_code || ''}
        </AppText>
        <Pressable accessibilityRole="button" accessibilityLabel="Sign out" onPress={() => setConfirming(true)} style={styles.signOut} hitSlop={spacing.xs}>
          <Icon name="log-out-outline" color={colors.danger} />
          <AppText variant="label" style={{ color: colors.danger }}>
            Sign out
          </AppText>
        </Pressable>
      </Card>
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
  group: { backgroundColor: colors.surface, borderRadius: radii.lg, borderCurve: 'continuous', overflow: 'hidden' },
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
export { StaffEmployee, StaffHr, StaffHrSection } from './hr';
export { StaffOperations, StaffOpsItem } from './operations';
export { StaffPromoCode, StaffPromoCodes } from './promo';
export { StaffRecord, StaffRecords, StaffSchedule, StaffSection } from './records';
export { useStaffProfileRefresh } from './shared';
