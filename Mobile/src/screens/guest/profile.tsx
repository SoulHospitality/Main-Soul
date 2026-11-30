import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { guestMe } from '@/api/endpoints/auth';
import { useSession } from '@/auth/session-store';
import { signOut } from '@/auth/session-service';
import { Chip } from '@/components/guest';
import { AppText, Avatar, Card, ConfirmationDialog, Icon, ScreenContainer, SecondaryButton } from '@/components/ui';
import { useI18n, useT } from '@/i18n';
import { colors, sizes, spacing } from '@/theme';
import { FormNotice } from '../auth/form';
import { SignInPrompt } from './shared';

export function GuestProfile() {
  const router = useRouter();
  const t = useT();
  const { status, guestUser } = useSession();
  const { language, setLanguage, restartForDirection } = useI18n();
  const [confirming, setConfirming] = useState(false);
  const signedIn = status === 'guest' && !!guestUser;
  const me = useQuery({ queryKey: ['guest', 'me'], queryFn: guestMe, enabled: signedIn });

  const languageCard = (
    <Card>
      <AppText variant="bodyStrong">{t('profile.language')}</AppText>
      <View style={styles.row}>
        <Chip label="English" selected={language === 'en'} onPress={() => setLanguage('en')} />
        <Chip label="العربية" selected={language === 'ar'} onPress={() => setLanguage('ar')} />
      </View>
      {restartForDirection ? <FormNotice tone="info" text={t('profile.rtlNote')} /> : null}
    </Card>
  );

  const staffEntry = (
    <Pressable accessibilityRole="button" accessibilityLabel={t('profile.staff')} onPress={() => router.push('/staff-sign-in')} style={styles.staff}>
      <Icon name="briefcase-outline" size={sizes.iconSm} color={colors.textSecondary} />
      <AppText variant="secondary" style={styles.flex}>
        {t('profile.team')}
      </AppText>
      <AppText variant="label" style={{ color: colors.primary }}>
        {t('profile.staff')}
      </AppText>
    </Pressable>
  );

  if (!signedIn) {
    return (
      <ScreenContainer scroll>
        <SignInPrompt title={t('profile.signInTitle')} message={t('profile.signInBody')} />
        {languageCard}
        {staffEntry}
      </ScreenContainer>
    );
  }

  const profile = me.data?.profile;
  const name = profile?.full_name || guestUser.user_metadata?.full_name || guestUser.email;
  return (
    <ScreenContainer scroll>
      <AppText variant="title" accessibilityRole="header">
        {t('profile.title')}
      </AppText>
      <Card>
        <View style={styles.row}>
          <Avatar name={name} />
          <View style={styles.flex}>
            <AppText variant="bodyStrong">{name}</AppText>
            <AppText variant="secondary" selectable>
              {profile?.email || guestUser.email}
            </AppText>
          </View>
        </View>
        {profile?.phone ? <Field label={t('profile.phone')} value={profile.phone} /> : null}
        {profile?.soul_points ? <Field label={t('profile.points')} value={String(profile.soul_points)} /> : null}
        <AppText variant="caption">{t('profile.editNote')}</AppText>
      </Card>
      <Pressable accessibilityRole="button" accessibilityLabel={t('profile.wishlist')} onPress={() => router.push('/guest/wishlist')} style={styles.item}>
        <Icon name="heart-outline" color={colors.primary} />
        <AppText variant="bodyStrong" style={styles.flex}>
          {t('profile.wishlist')}
        </AppText>
        <Icon name="chevron-forward" size={sizes.iconSm} color={colors.textSecondary} />
      </Pressable>
      {languageCard}
      <SecondaryButton title={t('common.signOut')} icon="log-out-outline" onPress={() => setConfirming(true)} />
      {staffEntry}
      <ConfirmationDialog
        visible={confirming}
        title={t('profile.signOutTitle')}
        message={t('profile.signOutBody')}
        confirmLabel={t('common.signOut')}
        cancelLabel={t('common.cancel')}
        onConfirm={async () => {
          setConfirming(false);
          await signOut('manual');
        }}
        onCancel={() => setConfirming(false)}
      />
    </ScreenContainer>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.field}>
      <AppText variant="secondary" style={styles.flex}>
        {label}
      </AppText>
      <AppText variant="body" selectable>
        {value}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
  flex: { flex: 1 },
  field: { flexDirection: 'row', alignItems: 'center', paddingTop: spacing.xs },
  staff: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: sizes.touchTarget, paddingVertical: spacing.xs, marginTop: spacing.md },
  item: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: sizes.controlHeight, paddingHorizontal: spacing.md, backgroundColor: colors.surface, borderRadius: 16 },
});
