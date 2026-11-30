import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSession } from '@/auth/session-store';
import { signOut } from '@/auth/session-service';
import { AppHeader, AppText, Avatar, Card, ConfirmationDialog, EmptyState, Icon, ScreenContainer, StatusBadge, type Tone } from '@/components/ui';
import { MOBILE_MODULES, modulePages, moreModules, type ModuleKey } from '@/pms/access';
import { useSocketStatus } from '@/realtime/socket';
import { colors, radii, sizes, spacing } from '@/theme';

const ROLE_LABELS: Record<string, string> = {
  admin: 'CEO',
  reservations: 'Reservations',
  reservations_web: 'Website reservations',
  reservations_manual: 'Reservations',
  reservations_manager: 'Reservations manager',
  operations: 'Operations',
  operations_supervisor: 'Operations supervisor',
  hr: 'HR',
  hr_supervisor: 'HR supervisor',
  finance: 'Finance',
  finance_manager: 'Finance manager',
  owners_relations: 'Owner relations',
  resale: 'Resale',
  resale_manager: 'Resale manager',
  unit_acquisition_agent: 'Unit acquisition',
  unit_acquisition_manager: 'Unit acquisition manager',
  marketing_pr: 'Marketing & PR',
  web_developer: 'Web developer',
};

const LIVE: Record<ReturnType<typeof useSocketStatus>, { tone: Tone; label: string }> = {
  live: { tone: 'success', label: 'Live updates on' },
  connecting: { tone: 'info', label: 'Connecting…' },
  offline: { tone: 'neutral', label: 'Live updates off' },
};

export function StaffDashboard() {
  const { staffUser, offline } = useSession();
  const live = LIVE[useSocketStatus()];
  const name = staffUser?.full_name || staffUser?.username || 'there';
  return (
    <ScreenContainer scroll>
      <View style={styles.greeting}>
        <Avatar name={name} />
        <View style={styles.flex}>
          <AppText variant="title" numberOfLines={1}>
            Hello, {name.split(' ')[0]}
          </AppText>
          <AppText variant="secondary">{ROLE_LABELS[staffUser?.role ?? ''] ?? staffUser?.role}</AppText>
        </View>
      </View>
      <View style={styles.row}>
        <StatusBadge tone={live.tone} label={live.label} />
        {offline ? <StatusBadge tone="warning" label="Offline: showing your last session" /> : null}
      </View>
      <EmptyState
        icon="grid-outline"
        title="Your day at a glance arrives in Week 3"
        message="Check-ins, open requests and new messages will show here, from the same data as the website PMS."
      />
    </ScreenContainer>
  );
}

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

const MODULE_WEEK: Record<ModuleKey, number> = { dashboard: 3, inbox: 3, crm: 3, inventory: 4, bookings: 3, operations: 4, promo_codes: 4, hr: 4 };

export const StaffInbox = () => <ModulePlaceholder module="inbox" week={MODULE_WEEK.inbox} />;
export const StaffBookings = () => <ModulePlaceholder module="bookings" week={MODULE_WEEK.bookings} />;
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
              onPress={() => router.push({ pathname: '/staff/module/[key]', params: { key: m.key } })}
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
  greeting: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  flex: { flex: 1 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  group: { backgroundColor: colors.surface, borderRadius: radii.lg, borderCurve: 'continuous', overflow: 'hidden' },
  item: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: sizes.controlHeight, paddingHorizontal: spacing.md },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  pressed: { backgroundColor: colors.surfaceSelected },
  signOut: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: sizes.touchTarget, marginTop: spacing.xs },
});
