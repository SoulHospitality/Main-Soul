import { Stack } from 'expo-router';
import { useGuestPush } from '@/notifications/push';
import { colors } from '@/theme';

/** Guest stack: the five tabs, and the screens that open above them. */
export default function GuestLayout() {
  useGuestPush();
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.page } }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="unit/[slug]" />
      <Stack.Screen name="book/[slug]" />
      <Stack.Screen name="checkout" />
      <Stack.Screen name="booking/[id]" />
      <Stack.Screen name="wishlist" />
      <Stack.Screen name="notifications" />
      <Stack.Screen name="chat" />
      <Stack.Screen name="legal/[kind]" />
      <Stack.Screen name="about" />
      <Stack.Screen name="faq" />
      <Stack.Screen name="delete-account" />
      <Stack.Screen name="host" />
      <Stack.Screen name="careers" />
    </Stack>
  );
}
