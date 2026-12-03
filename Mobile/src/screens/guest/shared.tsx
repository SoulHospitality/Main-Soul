import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { Keyframe, ReduceMotion } from 'react-native-reanimated';
import { haptic, nativeOnly } from '@/components/motion';
import { useSession } from '@/auth/session-store';
import { useToggleWishlist, useWishlist } from '@/api/guest-queries';
import type { UnitSummary } from '@/api/endpoints/guest';
import { EmptyState, Icon, PrimaryButton, SecondaryButton } from '@/components/ui';
import { useT } from '@/i18n';
import { colors, radii, sizes, spacing } from '@/theme';

/** Where an account is needed; browsing never asks for one. */
export function SignInPrompt({ title, message }: { title: string; message: string }) {
  const router = useRouter();
  const t = useT();
  return (
    <View style={styles.center}>
      <EmptyState icon="person-circle-outline" title={title} message={message} />
      <PrimaryButton title={t('common.signIn')} onPress={() => router.push('/sign-in')} />
      <SecondaryButton title={t('common.createAccount')} onPress={() => router.push('/sign-up')} />
    </View>
  );
}

/** Heart button that saves a stay on the server; signed-out guests are sent to sign in. */
export function SaveButton({ unit, floating = true, glass = false }: { unit: Pick<UnitSummary, 'wp_post_id' | 'slug' | 'title'>; floating?: boolean; glass?: boolean }) {
  const t = useT();
  const router = useRouter();
  const signedIn = useSession((s) => s.status === 'guest');
  const list = useWishlist();
  const toggle = useToggleWishlist();
  const saved = !!list.data?.some((w) => Number(w.listing_wp_id) === Number(unit.wp_post_id));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${saved ? t('unit.saved') : t('unit.save')}: ${unit.title}`}
      accessibilityState={{ selected: saved, busy: toggle.isPending }}
      disabled={toggle.isPending}
      hitSlop={spacing.xs}
      onPress={() => {
        if (!signedIn) return router.push('/sign-in');
        if (!saved) haptic.light();
        toggle.mutate({ wpPostId: unit.wp_post_id, slug: unit.slug, saved });
      }}
      style={[styles.heart, glass ? (saved ? styles.heartGlassOn : styles.heartGlass) : floating && styles.heartFloating]}
    >
      {/* Saving pops the heart once (occasional action, delight tier); un-saving just swaps the icon. */}
      <Animated.View key={saved ? 'on' : 'off'} entering={saved ? nativeOnly(HEART_POP) : undefined}>
        <Icon name={saved ? 'heart' : 'heart-outline'} size={glass ? 18 : undefined} color={saved ? colors.danger : glass ? colors.onBand : floating ? colors.text : colors.primary} />
      </Animated.View>
    </Pressable>
  );
}

const HEART_POP = new Keyframe({
  0: { transform: [{ scale: 0.6 }] },
  55: { transform: [{ scale: 1.18 }] },
  100: { transform: [{ scale: 1 }] },
})
  .duration(320)
  .reduceMotion(ReduceMotion.System);

export const guestStyles = StyleSheet.create({
  hRow: { gap: spacing.sm, paddingRight: spacing.lg },
});

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', gap: spacing.sm },
  heart: { width: sizes.touchTarget, height: sizes.touchTarget, alignItems: 'center', justifyContent: 'center', borderRadius: radii.full },
  heartFloating: { backgroundColor: 'rgba(255,255,255,0.92)' },
  // The website card's heart: glass circle, white when saved.
  heartGlass: { width: 40, height: 40, borderWidth: 1, borderColor: 'rgba(255,255,255,0.4)', backgroundColor: 'rgba(255,255,255,0.2)' },
  heartGlassOn: { width: 40, height: 40, borderWidth: 1, borderColor: colors.surface, backgroundColor: colors.surface },
});
