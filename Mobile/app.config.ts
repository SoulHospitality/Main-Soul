import { existsSync } from 'fs';
import type { ExpoConfig } from 'expo/config';

/** The single place the app's store identity is defined (approved 2026-11-30). */
const APP_ID = 'co.soulhospitality.app';

const config: ExpoConfig = {
  name: 'Soul Hospitality',
  slug: 'soul-hospitality',
  version: '1.0.0',
  scheme: 'soulhospitality',
  // Rotates so the schedule and attendance calendars can be used in landscape.
  orientation: 'default',
  icon: './assets/images/icon.png',
  userInterfaceStyle: 'light',
  ios: {
    bundleIdentifier: APP_ID,
    supportsTablet: false,
    icon: './assets/images/icon.png',
    // Clock-in passkeys belong to the website's domain; the website's apple-app-site-association lists this app.
    associatedDomains: ['webcredentials:soulhospitality.co'],
    // Only standard HTTPS encryption: answers App Store export compliance, so each build doesn't ask.
    config: { usesNonExemptEncryption: false },
    // Urgent alerts (late clock-in, late online requests) are time-sensitive: they break through Focus modes.
    entitlements: { 'com.apple.developer.usernotifications.time-sensitive': true },
    infoPlist: {
      NSLocationWhenInUseUsageDescription: 'Soul checks that you are at the office when you clock in or out.',
      NSFaceIDUsageDescription: 'Soul uses Face ID to confirm it is you when you clock in or out.',
    },
  },
  android: {
    package: APP_ID,
    // Android push (Firebase Cloud Messaging): google-services.json from the Soul Firebase project. On EAS it comes
    // from the GOOGLE_SERVICES_JSON file variable (expo.dev → Environment variables); locally from the git-ignored file.
    ...(process.env.GOOGLE_SERVICES_JSON
      ? { googleServicesFile: process.env.GOOGLE_SERVICES_JSON }
      : existsSync('./google-services.json')
        ? { googleServicesFile: './google-services.json' }
        : {}),
    // Clock-in checks the phone is at the office (precise location while the app is open).
    permissions: ['android.permission.ACCESS_COARSE_LOCATION', 'android.permission.ACCESS_FINE_LOCATION'],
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
    ['expo-notifications', { color: '#163d68' }],
    ['expo-image-picker', { photosPermission: 'Soul uses your photos to attach the ID documents a booking needs.', cameraPermission: 'Soul uses the camera to photograph the ID documents a booking needs.', microphonePermission: false }],
    ['expo-location', { locationWhenInUsePermission: 'Soul checks that you are at the office when you clock in or out.' }],
    ['expo-splash-screen', { backgroundColor: '#163d68', image: './assets/images/splash-icon.png', imageWidth: 140 }],
  ],
  experiments: { typedRoutes: true, reactCompiler: true },
  // EAS Update: JavaScript and asset changes reach installed builds without a store release. An update only reaches
  // builds with the same app version (runtimeVersion follows `version`): bump `version` for every native change.
  updates: { url: 'https://u.expo.dev/e412841b-9f1a-4fe0-96a8-dd99c25bf9ca' },
  runtimeVersion: { policy: 'appVersion' },
  // EAS project for development and store builds (not a secret).
  owner: 'omartv04',
  extra: { eas: { projectId: 'e412841b-9f1a-4fe0-96a8-dd99c25bf9ca' } },
};

export default config;
