import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Keyframe, ReduceMotion } from 'react-native-reanimated';
import { CSS_EASE_OUT, haptic, nativeOnly } from '@/components/motion';
import { AppText, Icon } from '@/components/ui';
import { useT } from '@/i18n';
import { colors, radii, spacing } from '@/theme';

/** Where the guest is in booking: Dates → Details → Sent. The filled bar eases to the current step. */
export function BookingSteps({ step }: { step: 0 | 1 | 2 }) {
  const t = useT();
  const labels = [t('book.stepDates'), t('book.stepDetails'), t('book.stepDone')];
  return (
    <View style={styles.wrap} accessible accessibilityRole="progressbar" accessibilityLabel={`${step + 1} / 3: ${labels[step]}`} accessibilityValue={{ min: 1, max: 3, now: step + 1 }}>
      <View style={styles.bars}>
        {labels.map((l, i) => (
          <Animated.View
            key={l}
            style={[
              styles.bar,
              {
                backgroundColor: i <= step ? colors.primary : colors.border,
                transitionProperty: 'backgroundColor',
                transitionDuration: 200,
                transitionTimingFunction: CSS_EASE_OUT,
              },
            ]}
          />
        ))}
      </View>
      <View style={styles.labels}>
        {labels.map((l, i) => (
          <AppText key={l} variant="caption" style={[styles.label, i === step && styles.current]}>
            {l}
          </AppText>
        ))}
      </View>
    </View>
  );
}

const POP = new Keyframe({
  0: { opacity: 0, transform: [{ scale: 0.8 }] },
  60: { opacity: 1, transform: [{ scale: 1.06 }] },
  100: { opacity: 1, transform: [{ scale: 1 }] },
})
  .duration(420)
  .reduceMotion(ReduceMotion.System);

/** The success moment after a booking request is sent: a check that lands once, with one haptic. */
export function SuccessMark() {
  useEffect(() => {
    haptic.success();
  }, []);
  return (
    <Animated.View entering={nativeOnly(POP)} style={styles.mark} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Icon name="checkmark" size={44} color={colors.onPrimary} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.xxs },
  bars: { flexDirection: 'row', gap: spacing.xxs },
  bar: { flex: 1, height: 4, borderRadius: radii.full },
  labels: { flexDirection: 'row' },
  label: { flex: 1, textAlign: 'center' },
  current: { color: colors.primary },
  mark: { alignSelf: 'center', width: 88, height: 88, borderRadius: radii.full, backgroundColor: colors.success, alignItems: 'center', justifyContent: 'center' },
});
