import { Redirect, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSession } from '@/auth/session-store';
import { signOut } from '@/auth/session-service';
import { AppHeader, AppText, Card, ConfirmationDialog, EmptyState, Icon, ScreenContainer } from '@/components/ui';
import { MOBILE_MODULES, modulePages, moreModules, type ModuleKey } from '@/pms/access';
import { colors, radii, sizes, spacing } from '@/theme';

function ModulePlaceholder({ module, week }: { module: ModuleKey; week: number }) {
  const user = useSession((s) => s.staffUser);
  const mod = MOBILE_MODULES.find((m) => m.key === module)!;
  const allowed = mod.always || modulePages(user, module).length > 0;
  return (
    <ScreenContainer>
      <AppText variant="title" accessibilityRole="header">
        {mod.label}
      </AppText>
      {allowed ? (
        <EmptyState icon={mod.icon} title={`${mod.label} arrives in Week ${week}`} message="It will use the same records as the website PMS." />
      ) : (
        <EmptyState icon="lock-closed-outline" title="No access" message={`Your account doesn't have access to ${mod.label}. Ask your manager if you need it.`} />
      )}
    </ScreenContainer>
  );
}

const MODULE_WEEK: Record<ModuleKey, number> = { dashboard: 3, inbox: 3, crm: 3, inventory: 3, bookings: 3, operations: 4, promo_codes: 4, hr: 4 };

/** Modules with their own screens; the rest still open the placeholder below. */
const MODULE_SCREENS: Partial<Record<ModuleKey, Href>> = { crm: '/staff/crm', inventory: '/staff/inventory' };
export const StaffOperations = () => <ModulePlaceholder module="operations" week={MODULE_WEEK.operations} />;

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
              onPress={() => router.push(MODULE_SCREENS[m.key] ?? { pathname: '/staff/module/[key]', params: { key: m.key } })}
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
  if (mod && allowed && MODULE_SCREENS[mod.key]) return <Redirect href={MODULE_SCREENS[mod.key]!} />;
  return (
    <>
      <AppHeader title={mod?.label ?? 'Not found'} onBack={() => (router.canGoBack() ? router.back() : router.replace('/staff/more'))} />
      <ScreenContainer edges={['left', 'right', 'bottom']}>
        {!mod ? (
          <EmptyState icon="help-circle-outline" title="This page doesn't exist" />
        ) : allowed ? (
          <EmptyState icon={mod.icon} title={`${mod.label} arrives in Week ${MODULE_WEEK[mod.key]}`} message="It will use the same records as the website PMS." />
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
export { useStaffProfileRefresh } from './shared';
