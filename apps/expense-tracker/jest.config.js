/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  roots: ['<rootDir>'],
  testMatch: [
    '<rootDir>/src/**/*.test.{ts,tsx}',
    '<rootDir>/app/**/*.test.{ts,tsx}',
  ],
  testPathIgnorePatterns: ['/node_modules/', '/android/', '/ios/', '/.expo/'],
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    '^@/assets/(.*)$': '<rootDir>/assets/$1',
    '^@should-be-free/local-action-engine$':
      '<rootDir>/../../packages/local-action-engine/src/index.ts',
    '^@should-be-free/local-action-engine/(.*)$':
      '<rootDir>/../../packages/local-action-engine/src/$1',
    '^whisper\\.rn/index$':
      '<rootDir>/../../node_modules/whisper.rn/lib/commonjs/index.js',
    '^lucide-react-native$':
      '<rootDir>/../../node_modules/lucide-react-native/dist/cjs/lucide-react-native.js',
  },
  transformIgnorePatterns: [
    '/node_modules/(?!(.pnpm|react-native|@react-native|@react-native-community|expo|@expo|@expo-google-fonts|expo-.*|react-navigation|@react-navigation|native-base|standard-navigation|@should-be-free|lucide-react-native|react-native-svg|zustand))',
    '/node_modules/react-native-reanimated/plugin/',
    '/node_modules/@react-native/babel-preset/',
  ],
  clearMocks: true,
};
