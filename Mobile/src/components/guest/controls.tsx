import { Pressable, StyleSheet, View } from 'react-native';
import { haptic } from '@/components/motion';
import { AppText, Icon } from '@/components/ui';
import { colors, radii, sizes, spacing } from '@/theme';

/** A filter choice (destination, project). */
export function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={() => {
        if (!selected) haptic.select();
        onPress();
      }}
      hitSlop={{ top: 6, bottom: 6 }}
      style={({ pressed }) => [styles.chip, selected && styles.chipOn, pressed && !selected && styles.chipPressed]}
    >
      <AppText variant="label" style={[styles.chipText, { color: selected ? colors.onPrimary : colors.text }]} numberOfLines={1}>
        {label}
      </AppText>
    </Pressable>
  );
}

/** − value + with limits; the buttons say what they change. */
export function Stepper({ label, value, min, max, onChange, hint }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void; hint?: string }) {
  const step = (d: number) => {
    const next = value + d;
    if (next < min || next > max) return;
    onChange(next);
  };
  return (
    <View style={styles.stepper}>
      <View style={styles.flex}>
        <AppText variant="bodyStrong">{label}</AppText>
        {hint ? <AppText variant="secondary">{hint}</AppText> : null}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={`Fewer ${label}`} accessibilityState={{ disabled: value <= min }} onPress={() => step(-1)} style={[styles.round, value <= min && styles.off]}>
        <Icon name="remove" color={colors.primary} />
      </Pressable>
      <AppText variant="heading" accessibilityLabel={`${label}: ${value}`} style={styles.value}>
        {value}
      </AppText>
      <Pressable accessibilityRole="button" accessibilityLabel={`More ${label}`} accessibilityState={{ disabled: value >= max }} onPress={() => step(1)} style={[styles.round, value >= max && styles.off]}>
        <Icon name="add" color={colors.primary} />
      </Pressable>
    </View>
  );
}

/** A titled block on a screen. */
export function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <AppText variant="heading" accessibilityRole="header" style={styles.flex}>
          {title}
        </AppText>
        {action}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  chipText: { fontSize: 14, lineHeight: 18 },
  chip: {
    minHeight: 34,
    paddingHorizontal: 14,
    justifyContent: 'center',
    borderRadius: radii.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipPressed: { backgroundColor: colors.surfaceSelected },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: sizes.controlHeight },
  flex: { flex: 1 },
  round: {
    width: sizes.touchTarget,
    height: sizes.touchTarget,
    borderRadius: sizes.touchTarget / 2,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  off: { opacity: 0.35 },
  value: { minWidth: 28, textAlign: 'center', fontVariant: ['tabular-nums'] },
  section: { gap: spacing.sm },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
});
