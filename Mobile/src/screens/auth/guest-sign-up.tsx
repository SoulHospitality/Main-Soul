import { Link, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { signUpGuest } from '@/auth/session-service';
import { AppHeader, AppText, PrimaryButton, ScreenContainer, TextInput } from '@/components/ui';
import { colors, spacing } from '@/theme';
import { FormNotice, isEmail, messageOf } from './form';

export function GuestSignUp() {
  const router = useRouter();
  const [form, setForm] = useState({ full_name: '', email: '', phone: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const edit = (key: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [key]: value }));

  const submit = async () => {
    setTried(true);
    if (!form.full_name.trim() || !isEmail(form.email) || !form.password) return;
    setBusy(true);
    setError(null);
    try {
      // The password rules live on the server; its message is shown as-is when a password is too weak.
      await signUpGuest({ email: form.email, password: form.password, full_name: form.full_name.trim(), phone: form.phone.trim() || undefined });
      router.replace('/guest');
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <AppHeader title="Create an account" onBack={() => (router.canGoBack() ? router.back() : router.replace('/guest'))} />
      <ScreenContainer scroll keyboard edges={['left', 'right', 'bottom']}>
        {error ? <FormNotice tone="danger" text={error} /> : null}
        <View style={{ gap: spacing.md }}>
          <TextInput label="Full name" value={form.full_name} onChangeText={edit('full_name')} autoComplete="name" textContentType="name"
            error={tried && !form.full_name.trim() ? 'Enter your name' : undefined} />
          <TextInput label="Email" value={form.email} onChangeText={edit('email')} keyboardType="email-address" autoCapitalize="none"
            autoCorrect={false} autoComplete="email" textContentType="emailAddress"
            error={tried && !isEmail(form.email) ? 'Enter a valid email' : undefined} />
          <TextInput label="Phone (optional)" value={form.phone} onChangeText={edit('phone')} keyboardType="phone-pad" autoComplete="tel"
            textContentType="telephoneNumber" hint="For booking updates on WhatsApp" />
          <TextInput label="Password" value={form.password} onChangeText={edit('password')} secure autoComplete="new-password"
            textContentType="newPassword" returnKeyType="go" onSubmitEditing={submit}
            error={tried && !form.password ? 'Choose a password' : undefined} />
          <PrimaryButton title="Create account" onPress={submit} loading={busy} />
        </View>
        <AppText variant="secondary">
          Already have an account?{' '}
          <Link href="/sign-in" replace style={{ color: colors.primary }}>
            Sign in
          </Link>
        </AppText>
      </ScreenContainer>
    </>
  );
}
