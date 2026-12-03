import { Redirect, Stack } from 'expo-router';
import { useSession } from '@/auth/session-store';
import { useStaffProfileRefresh } from '@/screens/staff';
import { colors } from '@/theme';

/**
 * Every staff screen. The root layout already admits only staff sessions; a required password change comes first.
 * Each screen checks its own page access too (screens/staff/shared.tsx PageGate), so deep links can't skip the menus.
 */
export default function StaffLayout() {
  const must = useSession((s) => s.mustChangePassword);
  useStaffProfileRefresh();
  if (must) return <Redirect href="/change-password" />;
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.page } }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="inbox/[id]" />
      <Stack.Screen name="bookings/[id]" />
      <Stack.Screen name="bookings/new" />
      <Stack.Screen name="clock" />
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
      <Stack.Screen name="schedule" />
      <Stack.Screen name="module/[key]" />
    </Stack>
  );
}
