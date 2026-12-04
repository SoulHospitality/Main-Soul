import { Link, Redirect, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSession } from '@/auth/session-store';
import { rememberedSignIn, signIn } from '@/auth/session-service';
import { Display, Eyebrow } from '@/components/site/editorial';
import { AppHeader, AppText, Icon, PrimaryButton, ScreenContainer, TextInput } from '@/components/ui';
import { useT } from '@/i18n';
import { useSiteT } from '@/i18n/site';
import { colors, fonts, spacing } from '@/theme';
import { FormNotice, messageOf } from './form';

const REASONS = {
  expired: 'Your session ended. Sign in again to continue.',
  owner: "Owner accounts can't use the staff app. The owner portal isn't in the app yet.",
} as const;

/**
 * The website's sign-in (Client/src/pages/SignInPage.jsx): one form for guests and staff. An email signs a guest in
 * (or staff, if it's a staff email); a Staff ID or username signs staff in. It is the app's only sign-in.
 * Remember me (on by default) keeps the session after the app closes and fills in the email or Staff ID next time;
 * off, the session lasts until the app is closed (lib: auth/token-storage).
 */
export function UnifiedSignIn() {
  const router = useRouter();
  const st = useSiteT();
  const t = useT();
  const { status, signedOutReason } = useSession();
  const [identity, setIdentity] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [remember, setRemember] = useState(true);

  useEffect(() => {
    let live = true;
    rememberedSignIn()
      .then((saved) => {
        if (!live) return;
        setRemember(saved.remember);
        if (saved.identity) setIdentity((current) => current || saved.identity);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  if (status === 'staff') return <Redirect href="/staff" />;

  const submit = async () => {
    setTried(true);
    if (!identity.trim() || !password) return;
    setBusy(true);
    setError(null);
    try {
      const kind = await signIn(identity, password, { remember });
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
          <Eyebrow dot label={st('auth.letsGetStarted')} />
          <Display lead={st('auth.welcomeBack')} size={40} />
          <AppText variant="secondary">{st('auth.signInSubtitle')}</AppText>
        </View>
        {reason ? <FormNotice tone="info" text={reason} /> : null}
        {error ? <FormNotice tone="danger" text={error} /> : null}
        <View style={styles.form}>
          <TextInput
            label={st('auth.identity')}
            placeholder={st('auth.identityPh')}
            value={identity}
            onChangeText={setIdentity}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="username"
            textContentType="username"
            returnKeyType="next"
            error={tried && !identity.trim() ? st('auth.identityPh') : undefined}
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
          <View style={styles.row}>
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: remember }}
              accessibilityLabel={t('profile.rememberMe')}
              onPress={() => setRemember((r) => !r)}
              hitSlop={8}
              style={styles.remember}
            >
              <Icon name={remember ? 'checkbox' : 'square-outline'} size={22} color={remember ? colors.primary : colors.textSecondary} />
              <AppText variant="label">{t('profile.rememberMe')}</AppText>
            </Pressable>
            <Pressable accessibilityRole="link" onPress={() => router.push('/forgot-password')} style={styles.forgot}>
              <AppText variant="label" style={styles.link}>
                {st('auth.forgot')}
              </AppText>
            </Pressable>
          </View>
          <PrimaryButton title={st('auth.signIn')} onPress={submit} loading={busy} />
        </View>
        <View style={styles.foot}>
          <AppText variant="secondary">
            {`${st('auth.noAccount')} `}
            <Link href="/sign-up" replace style={styles.link}>
              {st('auth.createTitle')}
            </Link>
          </AppText>
        </View>
      </ScreenContainer>
    </>
  );
}

const styles = StyleSheet.create({
  head: { gap: spacing.md, marginBottom: spacing.sm },
  form: { gap: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, flexWrap: 'wrap' },
  remember: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: 44 },
  forgot: { minHeight: 44, justifyContent: 'center' },
  link: { color: colors.primary, fontFamily: fonts.semibold },
  foot: { gap: spacing.md, alignItems: 'flex-start' },
});
