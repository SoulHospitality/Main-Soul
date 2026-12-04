import { createContext, use } from 'react';
import { Text, type TextProps } from 'react-native';
import { type, type TypeVariant } from '@/theme';

/** Inside the staff (PMS) area text uses Outfit, the website PMS typeface; elsewhere General Sans. */
export const PmsTypeContext = createContext(false);
/** The role accent inside the staff area (website .btn-primary); null elsewhere. */
export const PmsAccentContext = createContext<string | null>(null);
const OUTFIT: Record<string, string> = {
  'GeneralSans-Light': 'Outfit-Regular',
  'GeneralSans-Regular': 'Outfit-Regular',
  'GeneralSans-Medium': 'Outfit-Medium',
  'GeneralSans-Semibold': 'Outfit-SemiBold',
  'GeneralSans-Bold': 'Outfit-Bold',
};

/** The only place text styles are applied: screens pick a variant, never a font size. */
export function AppText({ variant = 'body', style, ...props }: TextProps & { variant?: TypeVariant }) {
  const pms = use(PmsTypeContext);
  const base = type[variant];
  return <Text style={[pms ? { ...base, fontFamily: OUTFIT[base.fontFamily] ?? base.fontFamily } : base, style]} {...props} />;
}
