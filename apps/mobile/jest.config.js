const preset = require('jest-expo/jest-preset')

module.exports = {
  ...preset,
  moduleNameMapper: {
    ...preset.moduleNameMapper,
    '^@lingui/core$': '<rootDir>/src/lib/lingui-shim.ts',
    '^react-native-gesture-handler$': '<rootDir>/jest/gesture-handler-mock.tsx',
  },
  transform: {
    ...preset.transform,
    // preset's \.[jt]sx?$ misses Lingui's .mjs builds — route them via babel-jest too
    '^.+\\.mjs$': preset.transform['\\.[jt]sx?$'],
  },
  testMatch: ['**/__tests__/**/*.test.{ts,tsx}'],
  // @lingui/* ships ESM-only builds; jest-expo's preset patterns would skip
  // transforming them, so extend the allow-list here (spike finding T0.3).
  transformIgnorePatterns: [
    '/node_modules/(?!(.pnpm|react-native|@react-native|@react-native-community|@lingui|expo|@expo|@expo-google-fonts|react-navigation|@react-navigation|@sentry/react-native|native-base|standard-navigation))',
    '/node_modules/react-native-reanimated/plugin/',
    '/node_modules/@react-native/babel-preset/',
  ],
}
