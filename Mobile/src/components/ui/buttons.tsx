import { ActivityIndicator, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors, radii, sizes, spacing } from '@/theme';
import { AppText } from './app-text';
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
  const fg = kind === 'secondary' ? colors.primary : colors.onPrimary;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: inactive, busy: !!loading }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        kind === 'primary' && { backgroundColor: pressed ? colors.primaryPressed : colors.primary },
        kind === 'destructive' && { backgroundColor: colors.danger, opacity: pressed ? 0.85 : 1 },
        kind === 'secondary' && [styles.secondary, pressed && { backgroundColor: colors.surfaceSelected }],
        disabled && styles.disabled,
        style,
      ]}
    >
      {/* The label stays laid out (invisible) while loading, so the button keeps its width. */}
      <View style={styles.row}>
        {icon ? <Icon name={icon} size={sizes.iconSm} color={fg} /> : null}
        <AppText variant="label" style={[{ color: fg }, loading && styles.hidden]}>
          {title}
        </AppText>
      </View>
      {loading ? <ActivityIndicator style={StyleSheet.absoluteFill} color={fg} /> : null}
    </Pressable>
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
