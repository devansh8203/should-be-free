const path = require('path');

const REPO_ROOT = path.resolve(__dirname, '../..');

/** @type {import('jest').Config} */
module.exports = {
  displayName: 'e2e',
  rootDir: REPO_ROOT,
  testEnvironment: 'node',
  roots: ['<rootDir>/tests/e2e'],
  testMatch: [
    '<rootDir>/tests/e2e/tier[1-5]/**/*.test.ts',
    '<rootDir>/tests/e2e/**/*.e2e.test.ts',
  ],
  testPathIgnorePatterns: ['/node_modules/', '/dist/', '/android/', '/ios/'],
  moduleFileExtensions: ['ts', 'tsx', 'js', 'mjs', 'cjs', 'json'],
  moduleNameMapper: {
    '^@should-be-free/local-action-engine$':
      '<rootDir>/packages/local-action-engine/src/index.ts',
    '^@should-be-free/local-action-engine/(.*)$':
      '<rootDir>/packages/local-action-engine/src/$1',
    '^@expense-tracker/(.*)$':
      '<rootDir>/apps/expense-tracker/src/$1',
    '^@should-be-free/expense-tracker/(.*)$':
      '<rootDir>/apps/expense-tracker/src/$1',
  },
  transform: {
    '^.+\\.tsx?$': [
      'ts-jest',
      {
        tsconfig: path.join(__dirname, 'tsconfig.json'),
        diagnostics: {
          warnOnly: false,
        },
      },
    ],
  },
  transformIgnorePatterns: ['/node_modules/'],
  setupFilesAfterEnv: ['<rootDir>/tests/e2e/helpers/jest.setup.ts'],
  testTimeout: 15000,
  clearMocks: true,
  restoreMocks: true,
  verbose: true,
};
