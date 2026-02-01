import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['coverage'] },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
  },
  {
    files: ['**/*.js'],
    extends: [tseslint.configs.disableTypeChecked],
  },
  {
    files: ['**/*.ts'],
    rules: {
      'no-console': ['error', { allow: ['warn', 'error'] }],
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
    },
  },
  {
    // core is pure (D27, D44): no DOM, browser, storage or UI code, so the extension and the Mac
    // app can both run it and it tests fast.
    files: ['src/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                'wxt',
                'wxt/*',
                '#imports',
                '@wxt-dev/*',
                '@webext-core/*',
                '@tauri-apps/*',
                'idb',
                'react',
                'react/*',
                'react-dom',
                'react-dom/*',
                'chart.js',
                'node:*',
                // Nothing outside the package: the extension, the app or the repo root.
                '**/extension/**',
                '**/desktop/**',
                '../../**',
              ],
              message:
                '@neuralfeed/core is pure: no DOM, browser, storage, UI, Node or out-of-package imports (D27).',
            },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        'browser',
        'chrome',
        'window',
        'document',
        'navigator',
        'location',
        'indexedDB',
        'localStorage',
        'performance',
      ],
    },
  },
  {
    // Reads the core's own sources to check which modules stay free of zod.
    files: ['src/constants.test.ts'],
    rules: { 'no-restricted-imports': 'off' },
  },
  {
    // expect(mock.method) reads mocks without calling them.
    files: ['**/*.test.ts'],
    rules: { '@typescript-eslint/unbound-method': 'off' },
  },
  prettier,
);
