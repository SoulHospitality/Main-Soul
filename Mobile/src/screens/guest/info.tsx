import { useMutation } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { api } from '@/api/client';
import { toApiError } from '@/api/errors';
import { useSession } from '@/auth/session-store';
import { signOut } from '@/auth/session-service';
import { AppHeader, AppText, Card, Icon, PrimaryButton, SecondaryButton, TextInput } from '@/components/ui';
import { CONTACT } from '@/config/contact';
import { useI18n } from '@/i18n';
import { useSiteT, useSiteValue } from '@/i18n/site';
import { colors, radii, screenPadding, spacing } from '@/theme';
import { FormNotice } from '../auth/form';

/** Same date as the website's policy pages (Client/src/pages/StaticPages.jsx LEGAL_UPDATED). */
const LEGAL_UPDATED = '2026-11-22';
export const LEGAL_KINDS = ['terms', 'privacy', 'refund-policy', 'delivery'] as const;
const LEGAL_TITLE: Record<string, string> = { terms: 'legal.terms', privacy: 'legal.privacy', 'refund-policy': 'legal.refund', delivery: 'legal.delivery' };

/** A guest page with a back arrow: the website's static pages, read in the app. */
function InfoScreen({ title, children }: { title: string; children: React.ReactNode }) {
  const router = useRouter();
  const back = () => (router.canGoBack() ? router.back() : router.replace('/guest/profile'));
  return (
    <View style={styles.root}>
      <AppHeader title={title} onBack={back} />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
    </View>
  );
}

function Bullets({ lines }: { lines: string[] }) {
  return (
    <View style={styles.bullets}>
      {lines.map((line) => (
        <View key={line} style={styles.bulletRow}>
          <AppText style={styles.dot}>•</AppText>
          <AppText style={styles.flex} selectable>
            {line}
          </AppText>
        </View>
      ))}
    </View>
  );
}

/** Terms, privacy, refund and booking policies: the website's own text (legal.pages.*). */
export function GuestLegal() {
  const { kind = 'terms' } = useLocalSearchParams<{ kind: string }>();
  const st = useSiteT();
  const sv = useSiteValue();
  const router = useRouter();
  const { language } = useI18n();
  const page = sv<{ intro?: string; sections?: { h: string; p: string[] }[] }>(`legal.pages.${kind}`);
  const updated = new Date(`${LEGAL_UPDATED}T00:00:00Z`).toLocaleDateString(language === 'ar' ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  return (
    <InfoScreen title={st(LEGAL_TITLE[kind] ?? 'legal.fallback')}>
      <AppText variant="caption">{st('legal.updated', { date: updated })}</AppText>
      {page?.intro ? <AppText selectable>{page.intro}</AppText> : null}
      {(page?.sections ?? []).map((s) => (
        <View key={s.h} style={styles.section}>
          <AppText variant="heading">{s.h}</AppText>
          {s.p.length > 1 ? <Bullets lines={s.p} /> : <AppText selectable>{s.p[0]}</AppText>}
        </View>
      ))}
      <Card>
        <AppText selectable>{st('legal.questions', { email: CONTACT.email, phone: CONTACT.phoneDisplay, address: 'New Cairo - Sadat Axis, Cairo, Egypt' })}</AppText>
      </Card>
      <View style={styles.links}>
        {LEGAL_KINDS.filter((k) => k !== kind).map((k) => (
          <Pressable key={k} accessibilityRole="link" onPress={() => router.replace(`/guest/legal/${k}` as Href)}>
            <AppText variant="label" style={styles.link}>
              {st(LEGAL_TITLE[k]!)}
            </AppText>
          </Pressable>
        ))}
      </View>
    </InfoScreen>
  );
}

/** The website's About page: story and values. */
export function GuestAbout() {
  const st = useSiteT();
  const router = useRouter();
  const values = ['quality', 'teamwork', 'respect', 'integrity', 'responsibility', 'innovative'];
  return (
    <InfoScreen title={st('nav.about')}>
      <AppText variant="title">{`${st('about.titleBefore')} ${st('about.titleEm')}`}</AppText>
      <AppText selectable>{st('about.heroBody')}</AppText>
      <View style={styles.section}>
        <AppText variant="index">{st('about.storyEyebrow')}</AppText>
        <AppText variant="heading">{`${st('about.storyTitleBefore')} ${st('about.storyTitleEm')}`}</AppText>
        <AppText selectable>{st('about.story1')}</AppText>
        <AppText selectable>{st('about.story2')}</AppText>
      </View>
      <View style={styles.section}>
        <AppText variant="index">{st('about.valuesEyebrow')}</AppText>
        <AppText variant="heading">{st('about.valuesTitle')}</AppText>
        {values.map((v) => (
          <Card key={v}>
            <AppText variant="bodyStrong">{st(`about.${v}Title`)}</AppText>
            <AppText variant="secondary">{st(`about.${v}Body`)}</AppText>
          </Card>
        ))}
      </View>
      <View style={styles.row}>
        <PrimaryButton title={st('about.workWithUs')} onPress={() => router.push('/guest/careers' as Href)} style={styles.flex} />
        <SecondaryButton title={st('about.contact')} onPress={() => router.navigate('/guest/support')} style={styles.flex} />
      </View>
    </InfoScreen>
  );
}

/** The website's FAQ. */
export function GuestFaq() {
  const st = useSiteT();
  return (
    <InfoScreen title={st('faq.title')}>
      <AppText selectable>{st('faq.body')}</AppText>
    </InfoScreen>
  );
}

/** A guest deletes their account (Profile → Delete account); the same rules as soulhospitality.co/account/delete. */
export function GuestDeleteAccount() {
  const st = useSiteT();
  const sv = useSiteValue();
  const router = useRouter();
  const signedIn = useSession((s) => s.status === 'guest');
  const email = useSession((s) => s.guestUser?.email);
  const [confirm, setConfirm] = useState('');
  const word = st('deleteAccount.confirmWord');
  const del = useMutation({
    mutationFn: async () => (await api.post('/auth/account/delete', { confirm: confirm.trim() })).data,
    onSuccess: async () => {
      await signOut('manual');
      router.replace('/guest');
    },
  });
  return (
    <InfoScreen title={st('deleteAccount.title')}>
      <AppText selectable>{st('deleteAccount.intro')}</AppText>
      <View style={styles.section}>
        <AppText variant="heading">{st('deleteAccount.removedTitle')}</AppText>
        <Bullets lines={sv<string[]>('deleteAccount.removed') ?? []} />
      </View>
      <View style={styles.section}>
        <AppText variant="heading">{st('deleteAccount.keptTitle')}</AppText>
        <Bullets lines={sv<string[]>('deleteAccount.kept') ?? []} />
      </View>
      <AppText variant="bodyStrong">{st('deleteAccount.upcoming')}</AppText>
      <Card>
        {signedIn ? (
          <>
            {email ? <AppText variant="secondary">{email}</AppText> : null}
            <TextInput label={st('deleteAccount.confirmLabel')} value={confirm} onChangeText={setConfirm} autoCapitalize="characters" autoCorrect={false} />
            {del.error ? <FormNotice tone="danger" text={toApiError(del.error).message} /> : null}
            <PrimaryButton
              title={del.isPending ? st('deleteAccount.deleting') : st('deleteAccount.button')}
              icon="trash-outline"
              disabled={confirm.trim().toUpperCase() !== word || del.isPending}
              loading={del.isPending}
              onPress={() => del.mutate()}
              style={styles.danger}
            />
          </>
        ) : (
          <>
            <AppText>{st('deleteAccount.signInFirst')}</AppText>
            <PrimaryButton title={st('deleteAccount.signIn')} onPress={() => router.push('/sign-in')} />
          </>
        )}
        <AppText variant="caption">{st('deleteAccount.noAccess', { email: CONTACT.email })}</AppText>
      </Card>
    </InfoScreen>
  );
}

/** Forgot password: the website's reset email (the link in it opens the website's reset page). */
export function ForgotPassword() {
  const st = useSiteT();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const send = useMutation({ mutationFn: async () => (await api.post<{ staff_contact_admin?: boolean }>('/auth/forgot-password', { email: email.trim() })).data });
  const staff = send.data?.staff_contact_admin;
  return (
    <InfoScreen title={st('auth.forgotTitle')}>
      {send.isSuccess ? (
        <Card>
          <Icon name={staff ? 'people-outline' : 'mail-open-outline'} size={28} color={colors.primary} />
          <AppText selectable>{staff ? 'Staff passwords are reset by your manager or the CEO in User Management.' : st('auth.forgotSent')}</AppText>
          <SecondaryButton title={st('auth.backSignIn')} onPress={() => router.back()} />
        </Card>
      ) : (
        <>
          <AppText variant="secondary">{st('auth.forgotSubtitle')}</AppText>
          <TextInput label={st('auth.email')} value={email} onChangeText={setEmail} placeholder={st('auth.emailPh')} keyboardType="email-address" autoCapitalize="none" autoComplete="email" />
          {send.error ? <FormNotice tone="danger" text={toApiError(send.error).message || st('auth.unableSend')} /> : null}
          <PrimaryButton title={send.isPending ? st('auth.sending') : st('auth.sendReset')} disabled={!/^\S+@\S+\.\S+$/.test(email.trim())} loading={send.isPending} onPress={() => send.mutate()} />
        </>
      )}
    </InfoScreen>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.page },
  body: { padding: screenPadding, gap: spacing.md, paddingBottom: spacing.xxxl },
  flex: { flex: 1 },
  section: { gap: spacing.sm, marginTop: spacing.sm },
  bullets: { gap: spacing.xs },
  bulletRow: { flexDirection: 'row', gap: spacing.xs },
  dot: { color: colors.textSecondary },
  links: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginTop: spacing.sm },
  link: { color: colors.primary, textDecorationLine: 'underline' },
  row: { flexDirection: 'row', gap: spacing.sm },
  danger: { backgroundColor: colors.danger, borderRadius: radii.full },
});
