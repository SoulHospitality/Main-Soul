import type { ExpoConfig } from 'expo/config';

/** The single place the app's store identity is defined (approved 2026-11-30). */
const APP_ID = 'co.soulhospitality.app';

const config: ExpoConfig = {
  name: 'Soul Hospitality',
  slug: 'soul-hospitality',
  version: '1.0.0',
  scheme: 'soulhospitality',
  orientation: 'portrait',
  icon: './assets/images/icon.png',
  userInterfaceStyle: 'light',
  ios: {
    bundleIdentifier: APP_ID,
    supportsTablet: false,
    icon: './assets/expo.icon',
  },
  android: {
    package: APP_ID,
    // No runtime permissions are requested in Week 1.
    permissions: [],
    blockedPermissions: ['android.permission.RECORD_AUDIO'],
    adaptiveIcon: {
      backgroundColor: '#163d68',
      foregroundImage: './assets/images/android-icon-foreground.png',
      backgroundImage: './assets/images/android-icon-background.png',
      monochromeImage: './assets/images/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
  },
  web: {
    output: 'single',
    favicon: './assets/images/favicon.png',
  },
  plugins: [
    'expo-router',
    'expo-secure-store',
    ['expo-splash-screen', { backgroundColor: '#163d68', image: './assets/images/splash-icon.png', imageWidth: 76 }],
  ],
  experiments: { typedRoutes: true, reactCompiler: true },
};

export default config;
