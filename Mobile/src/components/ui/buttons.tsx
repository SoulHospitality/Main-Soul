import { use } from 'react';
import { ActivityIndicator, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { PressScale } from '@/components/motion';
import { colors, radii, sizes, spacing } from '@/theme';
import { AppText, PmsAccentContext } from './app-text';
import { Icon, type IconName } from './icon';

interface ButtonProps {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

type Kind = 'primary' | 'secondary' | 'destructive';

function BaseButton({ title, onPress, disabled, loading, icon, style, testID, kind }: ButtonProps & { kind: Kind }) {
  const inactive = !!(disabled || loading);
  const accent = use(PmsAccentContext);
  const fg = kind === 'secondary' ? colors.primary : colors.onPrimary;
  return (
    <PressScale
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: inactive, busy: !!loading }}
      disabled={inactive}
      onPress={onPress}
      style={[
        styles.base,
        kind === 'primary' && { backgroundColor: accent ?? colors.primary },
        kind === 'destructive' && { backgroundColor: colors.danger },
        kind === 'secondary' && styles.secondary,
        disabled && styles.disabled,
        style,
      ]}
      pressedStyle={kind === 'primary' ? (accent ? { opacity: 0.88 } : { backgroundColor: colors.primaryPressed }) : kind === 'secondary' ? { backgroundColor: colors.surfaceSelected } : { opacity: 0.85 }}
    >
      {/* The label stays laid out (invisible) while loading, so the button keeps its width. */}
      <View style={styles.row}>
        {icon ? <Icon name={icon} size={sizes.iconSm} color={fg} /> : null}
        <AppText variant="label" style={[{ color: fg }, loading && styles.hidden]}>
          {title}
        </AppText>
      </View>
      {loading ? <ActivityIndicator style={StyleSheet.absoluteFill} color={fg} /> : null}
    </PressScale>
  );
}

export function PrimaryButton(props: ButtonProps & { destructive?: boolean }) {
  return <BaseButton {...props} kind={props.destructive ? 'destructive' : 'primary'} />;
}

export function SecondaryButton(props: ButtonProps) {
  return <BaseButton {...props} kind="secondary" />;
}

const styles = StyleSheet.create({
  base: {
    minHeight: sizes.controlHeight,
    paddingHorizontal: spacing.xl,
    borderRadius: radii.md,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondary: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderStrong },
  disabled: { opacity: 0.45 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  hidden: { opacity: 0 },
});
