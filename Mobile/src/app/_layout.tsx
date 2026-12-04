import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { useSession } from '@/auth/session-store';
import { installSession, restoreSession } from '@/auth/session-service';
import { loadLanguage } from '@/i18n';
import { AppProviders } from '@/providers';
import { bindSocketToSession } from '@/realtime/socket';
import { colors, fontFiles } from '@/theme';

SplashScreen.preventAutoHideAsync().catch(() => {});
installSession();

export default function RootLayout() {
  const [fontsLoaded] = useFonts(fontFiles);
  const status = useSession((s) => s.status);

  useEffect(() => {
    const unbind = bindSocketToSession();
    loadLanguage().catch(() => {});
    restoreSession().catch(() => useSession.setState({ status: 'signedOut' }));
    return unbind;
  }, []);

  const ready = fontsLoaded && status !== 'restoring';
  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);

  // The splash screen stays up until fonts load and the stored session is checked.
  if (!ready) return null;

  return (
    <AppProviders>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.page } }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="(auth)/sign-in" />
        <Stack.Screen name="(auth)/sign-up" />
        <Stack.Screen name="(auth)/staff-sign-in" />
        <Stack.Screen name="(auth)/forgot-password" />
        <Stack.Screen name="guest" />
        {/* Paymob returns here (soulhospitality://payment-result?order=…); the status is read from the server. */}
        <Stack.Screen name="payment-result" />
        {/* Staff screens exist only for a staff session; anyone else is sent to staff sign-in. */}
        <Stack.Protected guard={status === 'staff'} redirectTo="/staff-sign-in">
          <Stack.Screen name="staff" />
          <Stack.Screen name="change-password" />
        </Stack.Protected>
      </Stack>
    </AppProviders>
  );
}
