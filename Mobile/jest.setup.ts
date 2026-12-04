// Global test setup: native modules that have no JavaScript implementation under Jest.
jest.mock('@react-native-community/netinfo', () => require('@react-native-community/netinfo/jest/netinfo-mock.js'));

// Gesture Handler asks Worklets for the UI runtime on import; under Jest (web build of Worklets) that call throws.
jest.mock('react-native-worklets', () => ({ ...jest.requireActual('react-native-worklets'), getUIRuntimeHolder: () => ({}) }));

// Push notifications: no native module under Jest; registering is a no-op (no permission).
jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(async () => null),
  getPermissionsAsync: jest.fn(async () => ({ granted: false, status: 'denied' })),
  requestPermissionsAsync: jest.fn(async () => ({ granted: false, status: 'denied' })),
  getExpoPushTokenAsync: jest.fn(),
  getLastNotificationResponseAsync: jest.fn(async () => null),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  AndroidImportance: { HIGH: 4, MAX: 5 },
}));

jest.mock('expo-print', () => ({ printAsync: jest.fn(async () => {}) }));
jest.mock('react-native-webview', () => {
  const { View } = require('react-native');
  return { WebView: View };
});
