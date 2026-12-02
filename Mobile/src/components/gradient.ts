import { Platform, type ViewStyle } from 'react-native';

/**
 * A CSS linear gradient as a view background: React Native's built-in `experimental_backgroundImage` on iOS and
 * Android (New Architecture), plain `backgroundImage` on web. Used for photo scrims so text stays readable.
 */
export function gradient(css: string): ViewStyle {
  return (Platform.OS === 'web' ? { backgroundImage: css } : { experimental_backgroundImage: css }) as ViewStyle;
}
