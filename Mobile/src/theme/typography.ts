import type { TextStyle } from 'react-native';
import { colors } from './colors';

/** Font files bundled in assets/fonts (General Sans, ITF Free Font License); loaded in the root layout. */
export const fontFiles = {
  'GeneralSans-Regular': require('../../assets/fonts/GeneralSans-Regular.ttf'),
  'GeneralSans-Medium': require('../../assets/fonts/GeneralSans-Medium.ttf'),
  'GeneralSans-Semibold': require('../../assets/fonts/GeneralSans-Semibold.ttf'),
} as const;

const regular = 'GeneralSans-Regular';
const medium = 'GeneralSans-Medium';
const semibold = 'GeneralSans-Semibold';

/** Weights come from font files, never fontWeight (which would make iOS synthesize or fall back). */
export const type = {
  display: { fontFamily: semibold, fontSize: 32, lineHeight: 38, letterSpacing: -0.6, color: colors.text },
  title: { fontFamily: semibold, fontSize: 24, lineHeight: 30, letterSpacing: -0.4, color: colors.text },
  heading: { fontFamily: semibold, fontSize: 19, lineHeight: 25, letterSpacing: -0.2, color: colors.text },
  bodyStrong: { fontFamily: medium, fontSize: 16, lineHeight: 23, color: colors.text },
  body: { fontFamily: regular, fontSize: 16, lineHeight: 23, color: colors.text },
  label: { fontFamily: medium, fontSize: 15, lineHeight: 20, color: colors.text },
  secondary: { fontFamily: regular, fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  caption: { fontFamily: medium, fontSize: 12, lineHeight: 16, color: colors.textSecondary },
} as const satisfies Record<string, TextStyle>;

export type TypeVariant = keyof typeof type;
