import { useState } from 'react';
import { Pressable, StyleSheet, TextInput as RNTextInput, View, type TextInputProps as RNProps } from 'react-native';
import { colors, radii, sizes, spacing, type } from '@/theme';
import { AppText } from './app-text';
import { Icon } from './icon';

export interface TextInputProps extends Omit<RNProps, 'style' | 'secureTextEntry'> {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  error?: string;
  hint?: string;
  /** Password field: hidden, with a show/hide control. */
  secure?: boolean;
}

export function TextInput({ label, error, hint, secure, onFocus, onBlur, ...input }: TextInputProps) {
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(true);
  const describe = error ?? hint;
  return (
    <View style={styles.field}>
      <AppText variant="label">{label}</AppText>
      <View style={[styles.box, focused && styles.focused, !!error && styles.invalid]}>
        <RNTextInput
          accessibilityLabel={label}
          accessibilityHint={describe}
          placeholderTextColor={colors.placeholder}
          selectionColor={colors.primary}
          cursorColor={colors.primary}
          autoCapitalize={secure ? 'none' : input.autoCapitalize}
          {...input}
          secureTextEntry={secure ? hidden : false}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          style={[type.body, styles.input]}
        />
        {secure ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={hidden ? 'Show password' : 'Hide password'}
            hitSlop={spacing.xs}
            onPress={() => setHidden((h) => !h)}
            style={styles.trailing}
          >
            <Icon name={hidden ? 'eye-outline' : 'eye-off-outline'} color={colors.textSecondary} />
          </Pressable>
        ) : null}
      </View>
      {describe ? (
        <AppText variant="secondary" style={error ? styles.errorText : undefined}>
          {describe}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: spacing.xs },
  box: {
    minHeight: sizes.controlHeight,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.sm,
    borderCurve: 'continuous',
  },
  focused: { borderColor: colors.focus, borderWidth: 2 },
  invalid: { borderColor: colors.danger },
  input: { flex: 1, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  trailing: { minWidth: sizes.touchTarget, minHeight: sizes.touchTarget, alignItems: 'center', justifyContent: 'center' },
  errorText: { color: colors.danger },
});
