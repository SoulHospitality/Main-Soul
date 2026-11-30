import { Text, type TextProps } from 'react-native';
import { type, type TypeVariant } from '@/theme';

/** The only place text styles are applied: screens pick a variant, never a font size. */
export function AppText({ variant = 'body', style, ...props }: TextProps & { variant?: TypeVariant }) {
  return <Text style={[type[variant], style]} {...props} />;
}
