import { StyleSheet, View } from 'react-native';
import { colors, radii, spacing } from '@/theme';
import { AppText } from './app-text';

export type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

const tones: Record<Tone, { fg: string; bg: string }> = {
  success: { fg: colors.success, bg: colors.successTint },
  warning: { fg: colors.warning, bg: colors.warningTint },
  danger: { fg: colors.danger, bg: colors.dangerTint },
  info: { fg: colors.info, bg: colors.infoTint },
  neutral: { fg: colors.neutral, bg: colors.neutralTint },
};

/** Status always has words; the dot and tint only reinforce them. */
export function StatusBadge({ tone, label }: { tone: Tone; label: string }) {
  const t = tones[tone];
  return (
    <View style={[styles.badge, { backgroundColor: t.bg }]}>
      <View style={[styles.dot, { backgroundColor: t.fg }]} />
      <AppText variant="caption" style={{ color: t.fg }} numberOfLines={1}>
        {label}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: spacing.xs,
    paddingRight: spacing.xs + 2,
    paddingVertical: 3,
    borderRadius: radii.full,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
});
