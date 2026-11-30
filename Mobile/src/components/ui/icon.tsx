import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { colors, sizes } from '@/theme';

export type IconName = ComponentProps<typeof Ionicons>['name'];

/** One icon family (Ionicons) everywhere. Decorative unless a label is given. */
export function Icon({
  name,
  size = sizes.icon,
  color = colors.text,
  label,
}: {
  name: IconName;
  size?: number;
  color?: string;
  label?: string;
}) {
  return (
    <Ionicons
      name={name}
      size={size}
      color={color}
      accessible={!!label}
      accessibilityLabel={label}
      importantForAccessibility={label ? 'yes' : 'no-hide-descendants'}
    />
  );
}
