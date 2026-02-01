import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['.output', '.wxt'] },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      globals: globals.browser,
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
  },
  {
    files: ['**/*.js', '**/*.mjs'],
    extends: [tseslint.configs.disableTypeChecked],
  },
  {
    files: ['scripts/**'],
    languageOptions: { globals: globals.node },
  },
  reactHooks.configs.flat.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      'no-console': ['error', { allow: ['warn', 'error'] }],
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
    },
  },
  {
    // core is pure (D27): no DOM, browser, storage or UI code, so it runs anywhere and tests fast.
    files: ['src/core/**'],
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
                'idb',
                'react',
                'react/*',
                'react-dom',
                'react-dom/*',
                'chart.js',
                '**/adapters/**',
                '**/tracking/**',
                '**/storage/**',
                '**/background/**',
                '**/classifier/**',
                '**/entrypoints/**',
                '**/ui/**',
              ],
              message: 'src/core is pure: no DOM, browser, storage or UI imports (D27).',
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
    // Playwright fixtures receive a `use` callback, which is not React's use().
    files: ['e2e/**'],
    languageOptions: { globals: globals.node },
    rules: { 'react-hooks/rules-of-hooks': 'off' },
  },
  {
    // expect(mock.method) reads mocks without calling them.
    files: ['**/*.test.{ts,tsx}'],
    rules: { '@typescript-eslint/unbound-method': 'off' },
  },
  prettier,
);
