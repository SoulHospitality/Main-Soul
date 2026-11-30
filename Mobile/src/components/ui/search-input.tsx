import { Pressable, StyleSheet, TextInput as RNTextInput, View } from 'react-native';
import { colors, radii, sizes, spacing, type } from '@/theme';
import { Icon } from './icon';

export function SearchInput({
  value,
  onChangeText,
  placeholder,
  onSubmit,
}: {
  value: string;
  onChangeText: (text: string) => void;
  placeholder: string;
  onSubmit?: () => void;
}) {
  return (
    <View style={styles.box}>
      <Icon name="search-outline" size={sizes.iconSm} color={colors.textSecondary} />
      <RNTextInput
        accessibilityLabel={placeholder}
        accessibilityRole="search"
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.placeholder}
        selectionColor={colors.primary}
        returnKeyType="search"
        onSubmitEditing={onSubmit}
        autoCorrect={false}
        style={[type.body, styles.input]}
      />
      {value ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          hitSlop={spacing.xs}
          onPress={() => onChangeText('')}
          style={styles.clear}
        >
          <Icon name="close-circle" size={sizes.iconSm} color={colors.textSecondary} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    minHeight: sizes.controlHeightCompact,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingLeft: spacing.sm,
    backgroundColor: colors.surfaceMuted,
    borderRadius: radii.md,
    borderCurve: 'continuous',
  },
  input: { flex: 1, paddingVertical: spacing.xs },
  clear: { minWidth: sizes.touchTarget, minHeight: sizes.touchTarget, alignItems: 'center', justifyContent: 'center' },
});
