import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    restoreMocks: true,
    unstubGlobals: true,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts'],
      reporter: ['text-summary', 'json-summary', 'html'],
      // About two points under the coverage when the package was split out.
      thresholds: { statements: 97, branches: 93, functions: 98, lines: 98 },
    },
  },
});
