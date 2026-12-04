import type { TextStyle } from 'react-native';
import { colors } from './colors';

/** Font files bundled in assets/fonts (General Sans, ITF Free Font License); loaded in the root layout. */
export const fontFiles = {
  'GeneralSans-Regular': require('../../assets/fonts/GeneralSans-Regular.ttf'),
  'GeneralSans-Medium': require('../../assets/fonts/GeneralSans-Medium.ttf'),
  'GeneralSans-Semibold': require('../../assets/fonts/GeneralSans-Semibold.ttf'),
  'GeneralSans-Light': require('../../assets/fonts/GeneralSans-Light.ttf'),
  'GeneralSans-Bold': require('../../assets/fonts/GeneralSans-Bold.ttf'),
  // The website PMS typeface (Outfit, OFL): the staff side uses it, as the website PMS does.
  'Outfit-Regular': require('@expo-google-fonts/outfit/400Regular/Outfit_400Regular.ttf'),
  'Outfit-Medium': require('@expo-google-fonts/outfit/500Medium/Outfit_500Medium.ttf'),
  'Outfit-SemiBold': require('@expo-google-fonts/outfit/600SemiBold/Outfit_600SemiBold.ttf'),
  'Outfit-Bold': require('@expo-google-fonts/outfit/700Bold/Outfit_700Bold.ttf'),
} as const;

const regular = 'GeneralSans-Regular';
const medium = 'GeneralSans-Medium';
const semibold = 'GeneralSans-Semibold';
/** The website's display pair (.g-display): bold capitals with a light second line. */
export const fonts = { light: 'GeneralSans-Light', regular, medium, semibold, bold: 'GeneralSans-Bold' } as const;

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
  /** Dense secondary lines in staff lists (unit · dates · agent). */
  meta: { fontFamily: regular, fontSize: 13, lineHeight: 18, color: colors.textSecondary },
  /** Section labels above grouped content: small, spaced capitals. */
  overline: { fontFamily: semibold, fontSize: 11, lineHeight: 14, letterSpacing: 0.8, textTransform: 'uppercase', color: colors.textSecondary },
  /** Big numbers on dashboards and money strips. */
  stat: { fontFamily: semibold, fontSize: 26, lineHeight: 30, letterSpacing: -0.5, fontVariant: ['tabular-nums'], color: colors.text },
  /** The website's .g-index: small spaced capitals for section numbers and labels. */
  index: { fontFamily: medium, fontSize: 11, lineHeight: 15, letterSpacing: 1.1, textTransform: 'uppercase', color: colors.textSecondary },
} as const satisfies Record<string, TextStyle>;

export type TypeVariant = keyof typeof type;
