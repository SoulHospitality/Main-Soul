import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { useSession } from '@/auth/session-store';
import { changeStaffPassword, signOut } from '@/auth/session-service';
import { AppHeader, AppText, PrimaryButton, ScreenContainer, SecondaryButton, TextInput } from '@/components/ui';
import { spacing } from '@/theme';
import { FormNotice, messageOf } from './form';

/** Required before anything else when the server says so (first login, or a reset by HR). */
export function ChangePassword() {
  const router = useRouter();
  const must = useSession((s) => s.mustChangePassword);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);

  if (!must) return <Redirect href="/staff" />;

  const mismatch = !!confirm && confirm !== next;
  const submit = async () => {
    setTried(true);
    if (!current || !next || next !== confirm) return;
    setBusy(true);
    setError(null);
    try {
      await changeStaffPassword(current, next);
      router.replace('/staff');
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <AppHeader title="Change your password" />
      <ScreenContainer scroll keyboard edges={['left', 'right', 'bottom']}>
        <AppText variant="secondary">Choose a new password before you continue. It also changes on the website PMS.</AppText>
        {error ? <FormNotice tone="danger" text={error} /> : null}
        <View style={{ gap: spacing.md }}>
          <TextInput label="Current password" value={current} onChangeText={setCurrent} secure autoComplete="current-password"
            error={tried && !current ? 'Enter your current password' : undefined} />
          <TextInput label="New password" value={next} onChangeText={setNext} secure autoComplete="new-password" textContentType="newPassword"
            error={tried && !next ? 'Choose a new password' : undefined} />
          <TextInput label="Repeat new password" value={confirm} onChangeText={setConfirm} secure autoComplete="new-password"
            returnKeyType="go" onSubmitEditing={submit}
            error={mismatch || (tried && next !== confirm) ? "The passwords don't match" : undefined} />
          <PrimaryButton title="Change password" onPress={submit} loading={busy} />
          <SecondaryButton title="Sign out" onPress={() => signOut('manual')} disabled={busy} />
        </View>
      </ScreenContainer>
    </>
  );
}
