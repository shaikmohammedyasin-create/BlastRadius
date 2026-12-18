export default {
  testEnvironment: 'node',
  extensionsToTreatAsEsm: ['.ts'],
  transform: {
    '^.+\\.ts$': './jest.transformer.mjs',
  },
  testMatch: ['**/server/tests/**/*.test.ts'],
  testTimeout: 120000,
};
