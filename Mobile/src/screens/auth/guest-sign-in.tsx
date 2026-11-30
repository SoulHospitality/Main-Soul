import { Link, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { signInGuest } from '@/auth/session-service';
import { AppHeader, AppText, PrimaryButton, ScreenContainer, TextInput } from '@/components/ui';
import { colors, spacing } from '@/theme';
import { FormNotice, isEmail, messageOf } from './form';

export function GuestSignIn() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);

  const submit = async () => {
    setTried(true);
    if (!isEmail(email) || !password) return;
    setBusy(true);
    setError(null);
    try {
      await signInGuest(email, password);
      if (router.canGoBack()) router.back();
      else router.replace('/guest');
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <AppHeader title="Sign in" onBack={() => (router.canGoBack() ? router.back() : router.replace('/guest'))} />
      <ScreenContainer scroll keyboard edges={['left', 'right', 'bottom']}>
        <AppText variant="secondary">{"Sign in to book and to see your stays. It's the same account as on soulhospitality.co."}</AppText>
        {error ? <FormNotice tone="danger" text={error} /> : null}
        <View style={{ gap: spacing.md }}>
          <TextInput
            label="Email"
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            textContentType="emailAddress"
            error={tried && !isEmail(email) ? 'Enter the email you signed up with' : undefined}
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
        <AppText variant="secondary">
          New here?{' '}
          <Link href="/sign-up" replace style={{ color: colors.primary }}>
            Create an account
          </Link>
        </AppText>
      </ScreenContainer>
    </>
  );
}
