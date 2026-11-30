import { Redirect, Stack } from 'expo-router';
import { useSession } from '@/auth/session-store';
import { colors } from '@/theme';

/** Every staff screen. The root layout already admits only staff sessions; a required password change comes first. */
export default function StaffLayout() {
  const must = useSession((s) => s.mustChangePassword);
  if (must) return <Redirect href="/change-password" />;
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.page } }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="module/[key]" />
    </Stack>
  );
}
