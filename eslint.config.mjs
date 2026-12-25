// ESLint flat config.
//
// Deliberately small to start: rules that catch real bugs (undefined names,
// hook misuse, unreachable code, duplicate keys) are errors; formatting and
// style are left alone. Tighten over time rather than all at once.
import js from '@eslint/js';
import globals from 'globals';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';

const vitestGlobals = {
  describe: 'readonly',
  test: 'readonly',
  it: 'readonly',
  expect: 'readonly',
  vi: 'readonly',
  beforeAll: 'readonly',
  beforeEach: 'readonly',
  afterAll: 'readonly',
  afterEach: 'readonly',
};

export default [
  { ignores: ['build/', 'build-demo/', 'dist/', 'coverage/', '**/node_modules/'] },

  js.configs.recommended,

  // Browser app. JSX is allowed in .js files too (see vite.config.js).
  {
    files: ['src/**/*.{js,jsx}'],
    plugins: { react, 'react-hooks': reactHooks },
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: {
        ...globals.browser,
        // vite.config.js shims process.env.REACT_APP_* into the browser bundle.
        process: 'readonly',
      },
    },
    settings: { react: { version: 'detect' } },
    rules: {
      ...react.configs.flat.recommended.rules,
      ...react.configs.flat['jsx-runtime'].rules,
      'react/prop-types': 'off',
      // Apostrophes in JSX text render fine; escaping them is style, not safety.
      'react/no-unescaped-entities': 'off',
      // `tutorial-step` is a deliberate DOM attribute the tutorials target.
      'react/no-unknown-property': ['error', { ignore: ['tutorial-step'] }],
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      // `import React` is conventional even with the automatic JSX runtime.
      'no-unused-vars': ['warn', { args: 'none', ignoreRestSiblings: true, caughtErrors: 'none', varsIgnorePattern: '^React$' }],
    },
  },

  // Tests run under Vitest (globals: true) in jsdom or Node.
  {
    files: ['src/**/*.test.{js,jsx}', 'src/**/__tests__/**/*.{js,jsx}', 'server/__tests__/**/*.js', 'supabase/__tests__/**/*.js'],
    languageOptions: { globals: { ...globals.node, ...vitestGlobals } },
  },

  // Database tests (Vitest, ESM, Node).
  {
    files: ['supabase/__tests__/**/*.js'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module' },
  },

  // Relay: CommonJS on Node.
  {
    files: ['server/**/*.js'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'commonjs', globals: globals.node },
    rules: {
      'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none' }],
    },
  },

  // Relay tests are ESM (Vitest), unlike the CommonJS relay they test.
  {
    files: ['server/__tests__/**/*.js'],
    languageOptions: { sourceType: 'module' },
  },

  // Build tooling configs (ESM, run by Node).
  {
    files: ['*.config.js', '*.config.mjs'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: globals.node },
  },
];
