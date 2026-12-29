import { defineConfig } from 'eslint/config';
import expoConfig from 'eslint-config-expo/flat.js';
import globals from 'globals';

const ENGINE_FORBIDDEN_APPS_REGEX = '(^|/)apps(/|$)';
const ENGINE_FORBIDDEN_APP_PKG_REGEX = '^@should-be-free/expense-tracker(/|$)';
const ENGINE_FORBIDDEN_UI_DB_REGEX =
  '^(react|react-dom|react-native(-[^/]+)?|lucide-react-native|@testing-library/react-native|expo|expo-sqlite|expo-router|expo-status-bar|expo-haptics|expo-splash-screen|expo-system-ui|expo-font|expo-linking|expo-sharing|expo-document-picker|expo-constants|expo-dev-client|jest-expo|zustand|node:sqlite|better-sqlite3|sqlite3)(/|$)';
const ENGINE_FORBIDDEN_ALL_ESQUERY_REGEX = [
  ENGINE_FORBIDDEN_APPS_REGEX,
  ENGINE_FORBIDDEN_APP_PKG_REGEX,
  ENGINE_FORBIDDEN_UI_DB_REGEX,
]
  .join('|')
  .replaceAll('/', '\\/');

const forbiddenLiteralAndTemplateSelectors = (parentSelector) =>
  [
    `${parentSelector} Literal[value=/${ENGINE_FORBIDDEN_ALL_ESQUERY_REGEX}/]`,
    `${parentSelector} TemplateElement[value.raw=/${ENGINE_FORBIDDEN_ALL_ESQUERY_REGEX}/]`,
    `${parentSelector} TemplateElement[value.cooked=/${ENGINE_FORBIDDEN_ALL_ESQUERY_REGEX}/]`,
  ].join(', ');

const memberCalleeSelectors = (propertyName, objectName = null) => {
  const objFilter = (ref) => (objectName ? `[${ref}.object.name='${objectName}']` : '');
  const propFilters = (ref) => [
    `[${ref}.property.name='${propertyName}']`,
    `[${ref}.property.value='${propertyName}']`,
    `[${ref}.property.type='TemplateLiteral'][${ref}.property.quasis.0.value.cooked='${propertyName}']`,
  ];
  return [
    ...propFilters('callee').map(
      (prop) => `CallExpression[callee.type='MemberExpression']${objFilter('callee')}${prop}`,
    ),
    ...propFilters('callee.expression').map(
      (prop) =>
        `CallExpression[callee.type='ChainExpression'][callee.expression.type='MemberExpression']${objFilter('callee.expression')}${prop}`,
    ),
  ];
};

export default defineConfig([
  // 1. Global ignores (never lint build artifacts, native folders, E2E track, or .agents/)
  {
    ignores: [
      '**/node_modules/**',
      '**/.agents/**',
      '**/.expo/**',
      '**/android/**',
      '**/ios/**',
      '**/dist/**',
      '**/build/**',
      '**/coverage/**',
      '**/tests/e2e/**',
    ],
  },

  // 2. Expo SDK 58 official flat config (JS + TS + React + React Hooks + Expo + Import)
  ...expoConfig,

  // 3. Monorepo TypeScript import resolver restoration (fixes flat/default.js override)
  {
    settings: {
      'import/resolver': {
        typescript: {
          alwaysTryTypes: true,
          project: [
            'tsconfig.base.json',
            'packages/*/tsconfig.json',
            'apps/*/tsconfig.json',
          ],
        },
        node: {
          extensions: ['.ts', '.tsx', '.d.ts', '.js', '.jsx', '.mjs', '.cjs', '.json'],
        },
      },
    },
    rules: {
      // Allow Node built-in `node:*` imports (e.g. `node:sqlite`, `node:path`)
      'import/no-unresolved': ['error', { ignore: ['^node:'] }],
    },
  },

  // 4. Node config scripts at root and workspaces (eslint/jest/metro configs)
  {
    files: [
      'eslint.config.mjs',
      '**/jest.config.{js,cjs,mjs}',
      '**/metro.config.{js,cjs,mjs}',
      'scripts/**/*.{js,mjs,cjs}',
    ],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
    },
  },

  // 5. Jest test files across all workspaces
  {
    files: ['**/__tests__/**/*.{ts,tsx,js,jsx}', '**/*.test.{ts,tsx,js,jsx}'],
    languageOptions: {
      globals: {
        ...globals.jest,
        ...globals.node,
      },
    },
  },

  // 6. HARD ARCHITECTURAL BOUNDARY: packages/local-action-engine
  //    MUST remain 100% domain-agnostic, zero-UI, zero-SQLite, zero imports from apps/
  {
    files: ['packages/local-action-engine/**/*.{ts,tsx,js,jsx,mjs,cjs}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: ENGINE_FORBIDDEN_APPS_REGEX,
              message:
                'Architectural boundary violation: packages/local-action-engine must NEVER import from apps/.',
            },
            {
              regex: ENGINE_FORBIDDEN_APP_PKG_REGEX,
              message:
                'Architectural boundary violation: packages/local-action-engine must NEVER import @should-be-free/expense-tracker.',
            },
            {
              regex: ENGINE_FORBIDDEN_UI_DB_REGEX,
              message:
                'Architectural boundary violation: packages/local-action-engine must stay UI-free and SQLite-free (no react, react-dom, react-native*, lucide-react-native, Expo UI/app packages, expo-sqlite, expo-router, zustand, node:sqlite, better-sqlite3, or sqlite3).',
            },
          ],
        },
      ],
      // Defense-in-depth: block CommonJS require()/require.resolve()/module.require(),
      // dynamic import(), TS inline import('...').Foo / typeof import('...'), and
      // TSExternalModuleReference (import x = require('...')) across string literals,
      // template literals (static & interpolated), binary concatenations, type assertions,
      // conditional/logical expressions, and computed/optional-chained member keys
      'no-restricted-syntax': [
        'error',
        {
          selector: forbiddenLiteralAndTemplateSelectors("CallExpression[callee.name='require']"),
          message:
            'Architectural boundary violation: packages/local-action-engine must NEVER require() from apps/ or UI/SQLite libraries.',
        },
        {
          selector: memberCalleeSelectors('resolve', 'require')
            .map(forbiddenLiteralAndTemplateSelectors)
            .join(', '),
          message:
            'Architectural boundary violation: packages/local-action-engine must NEVER require.resolve() from apps/ or UI/SQLite libraries.',
        },
        {
          selector: memberCalleeSelectors('require')
            .map(forbiddenLiteralAndTemplateSelectors)
            .join(', '),
          message:
            'Architectural boundary violation: packages/local-action-engine must NEVER invoke .require() on apps/ or UI/SQLite libraries.',
        },
        {
          selector: forbiddenLiteralAndTemplateSelectors('ImportExpression'),
          message:
            'Architectural boundary violation: packages/local-action-engine must NEVER dynamically import() from apps/ or UI/SQLite libraries.',
        },
        {
          selector: [
            `TSImportType > Literal[value=/${ENGINE_FORBIDDEN_ALL_ESQUERY_REGEX}/]`,
            `TSImportType > TSLiteralType > Literal[value=/${ENGINE_FORBIDDEN_ALL_ESQUERY_REGEX}/]`,
            `TSImportType > TemplateLiteral > TemplateElement[value.raw=/${ENGINE_FORBIDDEN_ALL_ESQUERY_REGEX}/]`,
            `TSImportType > TemplateLiteral > TemplateElement[value.cooked=/${ENGINE_FORBIDDEN_ALL_ESQUERY_REGEX}/]`,
            `TSImportType > TSLiteralType > TemplateLiteral > TemplateElement[value.raw=/${ENGINE_FORBIDDEN_ALL_ESQUERY_REGEX}/]`,
            `TSImportType > TSLiteralType > TemplateLiteral > TemplateElement[value.cooked=/${ENGINE_FORBIDDEN_ALL_ESQUERY_REGEX}/]`,
          ].join(', '),
          message:
            'Architectural boundary violation: packages/local-action-engine must NEVER use inline import() type references to apps/ or UI/SQLite libraries.',
        },
        {
          selector: forbiddenLiteralAndTemplateSelectors('TSExternalModuleReference'),
          message:
            'Architectural boundary violation: packages/local-action-engine must NEVER use import = require() with apps/ or UI/SQLite libraries.',
        },
      ],
      // Defense-in-depth: filesystem-resolved zone check via eslint-plugin-import
      'import/no-restricted-paths': [
        'error',
        {
          zones: [
            {
              target: './packages/local-action-engine',
              from: './apps',
              message:
                'Architectural boundary violation: packages/local-action-engine cannot import files from apps/.',
            },
          ],
        },
      ],
    },
  },
]);
