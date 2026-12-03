import { Link, Redirect, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSession } from '@/auth/session-store';
import { signIn } from '@/auth/session-service';
import { Display, Eyebrow } from '@/components/site/editorial';
import { AppHeader, AppText, PrimaryButton, ScreenContainer, TextInput } from '@/components/ui';
import { SITE_ORIGIN } from '@/config/contact';
import { useSiteT } from '@/i18n/site';
import { colors, fonts, spacing } from '@/theme';
import { FormNotice, messageOf } from './form';

const REASONS = {
  expired: 'Your session ended. Sign in again to continue.',
  owner: "Owner accounts can't use the staff app. The owner portal isn't in the app yet.",
} as const;

/**
 * The website's sign-in (Client/src/pages/SignInPage.jsx): one form for guests and staff. An email signs a guest in
 * (or staff, if it's a staff email); a Staff ID or username signs staff in. `staffOnly` is the website's staff form
 * (/sign-in?staff=1), reached from Profile → Staff sign-in.
 */
export function UnifiedSignIn({ staffOnly = false }: { staffOnly?: boolean }) {
  const router = useRouter();
  const st = useSiteT();
  const { status, signedOutReason } = useSession();
  const [identity, setIdentity] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);

  if (staffOnly && status === 'staff') return <Redirect href="/staff" />;

  const submit = async () => {
    setTried(true);
    if (!identity.trim() || !password) return;
    setBusy(true);
    setError(null);
    try {
      const kind = await signIn(identity, password, { staffOnly });
      if (kind === 'staff') router.replace('/staff');
      else if (router.canGoBack()) router.back();
      else router.replace('/guest');
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  const reason = !error && signedOutReason && signedOutReason !== 'manual' ? REASONS[signedOutReason] : null;
  const close = () => (router.canGoBack() ? router.back() : router.replace('/guest'));
  return (
    <>
      <AppHeader title="" onBack={close} />
      <ScreenContainer scroll keyboard edges={['left', 'right', 'bottom']}>
        <View style={styles.head}>
          <Eyebrow dot label={staffOnly ? st('auth.staffAccess') : st('auth.letsGetStarted')} />
          <Display lead={staffOnly ? st('auth.staffSignInTitle') : st('auth.welcomeBack')} size={40} />
          <AppText variant="secondary">{staffOnly ? st('auth.staffPmsTitle') : st('auth.signInSubtitle')}</AppText>
        </View>
        {reason ? <FormNotice tone="info" text={reason} /> : null}
        {error ? <FormNotice tone="danger" text={error} /> : null}
        <View style={styles.form}>
          <TextInput
            label={staffOnly ? st('auth.username') : st('auth.identity')}
            placeholder={staffOnly ? st('auth.staffUsernamePh') : st('auth.identityPh')}
            value={identity}
            onChangeText={setIdentity}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="username"
            textContentType="username"
            returnKeyType="next"
            error={tried && !identity.trim() ? (staffOnly ? st('auth.staffUsernamePh') : st('auth.identityPh')) : undefined}
          />
          <TextInput
            label={st('auth.password')}
            placeholder={st('auth.passwordPh')}
            value={password}
            onChangeText={setPassword}
            secure
            autoComplete="current-password"
            textContentType="password"
            returnKeyType="go"
            onSubmitEditing={submit}
            error={tried && !password ? st('auth.passwordPh') : undefined}
          />
          {!staffOnly ? (
            <Pressable accessibilityRole="link" onPress={() => WebBrowser.openBrowserAsync(`${SITE_ORIGIN}/forgot-password`).catch(() => {})} style={styles.forgot}>
              <AppText variant="label" style={styles.link}>
                {st('auth.forgot')}
              </AppText>
            </Pressable>
          ) : null}
          <PrimaryButton title={staffOnly ? st('auth.signInToPms') : st('auth.signIn')} onPress={submit} loading={busy} />
        </View>
        {!staffOnly ? (
          <View style={styles.foot}>
            <AppText variant="secondary">
              {`${st('auth.noAccount')} `}
              <Link href="/sign-up" replace style={styles.link}>
                {st('auth.createTitle')}
              </Link>
            </AppText>
            <Link href="/staff-sign-in" replace style={styles.staff}>
              {st('auth.staffSignInCta')}
            </Link>
          </View>
        ) : null}
      </ScreenContainer>
    </>
  );
}

const styles = StyleSheet.create({
  head: { gap: spacing.md, marginBottom: spacing.sm },
  form: { gap: spacing.md },
  forgot: { alignSelf: 'flex-end', minHeight: 32, justifyContent: 'center' },
  link: { color: colors.primary, fontFamily: fonts.semibold },
  foot: { gap: spacing.md, alignItems: 'flex-start' },
  staff: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 14, textDecorationLine: 'underline' },
});
