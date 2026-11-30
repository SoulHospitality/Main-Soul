import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { useSession } from '@/auth/session-store';
import { signInStaff } from '@/auth/session-service';
import { AppHeader, AppText, PrimaryButton, ScreenContainer, TextInput } from '@/components/ui';
import { spacing } from '@/theme';
import { FormNotice, messageOf } from './form';

const REASONS = {
  expired: 'Your session ended. Sign in again to continue.',
  owner: "Owner accounts can't use the staff app. The owner portal isn't in the app yet.",
} as const;

export function StaffSignIn() {
  const router = useRouter();
  const { status, signedOutReason } = useSession();
  const [identity, setIdentity] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);

  if (status === 'staff') return <Redirect href="/staff" />;

  const submit = async () => {
    setTried(true);
    if (!identity.trim() || !password) return;
    setBusy(true);
    setError(null);
    try {
      await signInStaff(identity, password);
      router.replace('/staff');
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  const reason = !error && signedOutReason && signedOutReason !== 'manual' ? REASONS[signedOutReason] : null;
  return (
    <>
      <AppHeader title="Staff sign-in" onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      <ScreenContainer scroll keyboard edges={['left', 'right', 'bottom']}>
        <AppText variant="secondary">Use the Staff ID, username or email you use on the website PMS.</AppText>
        {reason ? <FormNotice tone="info" text={reason} /> : null}
        {error ? <FormNotice tone="danger" text={error} /> : null}
        <View style={{ gap: spacing.md }}>
          <TextInput
            label="Staff ID, username or email"
            value={identity}
            onChangeText={setIdentity}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="username"
            textContentType="username"
            returnKeyType="next"
            error={tried && !identity.trim() ? 'Enter your Staff ID, username or email' : undefined}
          />
          <TextInput
            label="Password"
            value={password}
            onChangeText={setPassword}
            secure
            autoComplete="current-password"
            textContentType="password"
            returnKeyType="go"
            onSubmitEditing={submit}
            error={tried && !password ? 'Enter your password' : undefined}
          />
          <PrimaryButton title="Sign in" onPress={submit} loading={busy} />
        </View>
      </ScreenContainer>
    </>
  );
}
