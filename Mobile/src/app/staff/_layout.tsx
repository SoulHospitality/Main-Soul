import { Redirect, Stack } from 'expo-router';
import { useSession } from '@/auth/session-store';
import { PmsAccentContext, PmsTypeContext } from '@/components/ui';
import { useStaffPush } from '@/notifications/push';
import { useStaffProfileRefresh } from '@/screens/staff';
import { colors } from '@/theme';
import { usePmsTheme } from '@/theme/pms';

/**
 * Every staff screen. The root layout already admits only staff sessions; a required password change comes first.
 * Each screen checks its own page access too (screens/staff/shared.tsx PageGate), so deep links can't skip the menus.
 * Text uses Outfit here, the website PMS typeface.
 */
export default function StaffLayout() {
  const must = useSession((s) => s.mustChangePassword);
  const theme = usePmsTheme();
  useStaffProfileRefresh();
  useStaffPush();
  if (must) return <Redirect href="/change-password" />;
  return (
    <PmsTypeContext value={true}>
      <PmsAccentContext value={theme.accent}>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.page } }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="inbox/[id]" />
        <Stack.Screen name="mail/index" />
        <Stack.Screen name="mail/[uid]" />
        <Stack.Screen name="mail/compose" />
        <Stack.Screen name="mail/settings" />
        <Stack.Screen name="bookings/[id]" />
        <Stack.Screen name="bookings/new" />
        <Stack.Screen name="notifications" />
        <Stack.Screen name="crm/index" />
        <Stack.Screen name="crm/[id]" />
        <Stack.Screen name="inventory/index" />
        <Stack.Screen name="inventory/[id]" />
        <Stack.Screen name="ops/[kind]/[id]" />
        <Stack.Screen name="hr/index" />
        <Stack.Screen name="hr/[section]" />
        <Stack.Screen name="hr/employee/[id]" />
        <Stack.Screen name="promo/index" />
        <Stack.Screen name="promo/[id]" />
        <Stack.Screen name="section/[module]" />
        <Stack.Screen name="records/[key]/index" />
        <Stack.Screen name="records/[key]/[id]" />
        <Stack.Screen name="module/[key]" />
        <Stack.Screen name="users/index" />
        <Stack.Screen name="users/[id]" />
        <Stack.Screen name="jobs/index" />
        <Stack.Screen name="owner-statement" />
      </Stack>
      </PmsAccentContext>
    </PmsTypeContext>
  );
}
