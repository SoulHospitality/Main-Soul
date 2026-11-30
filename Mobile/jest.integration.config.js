// Integration tests against a LOCAL server (see integration/local-api.test.ts). The node preset gives real
// networking (axios http adapter, socket.io-client over ws); unit tests keep the React Native preset.
const base = require('./package.json').jest;

module.exports = {
  preset: 'jest-expo/node',
  testMatch: ['<rootDir>/integration/**/*.test.ts'],
  moduleNameMapper: base.moduleNameMapper,
  setupFiles: base.setupFiles,
};
