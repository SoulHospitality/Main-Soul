// Global test setup: native modules that have no JavaScript implementation under Jest.
jest.mock('@react-native-community/netinfo', () => require('@react-native-community/netinfo/jest/netinfo-mock.js'));

// Gesture Handler asks Worklets for the UI runtime on import; under Jest (web build of Worklets) that call throws.
jest.mock('react-native-worklets', () => ({ ...jest.requireActual('react-native-worklets'), getUIRuntimeHolder: () => ({}) }));
