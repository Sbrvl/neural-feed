import { defineConfig } from 'vitest/config';
import { WxtVitest } from 'wxt/testing/vitest-plugin';

export default defineConfig({
  plugins: [WxtVitest()],
  test: {
    restoreMocks: true,
    unstubGlobals: true,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        'src/**/*.test.{ts,tsx}',
        'src/**/*.bench.ts',
        'src/perf-budget.ts',
        'src/adapters/test-dom.ts',
      ],
      reporter: ['text-summary', 'json-summary', 'html'],
      // About two points under the coverage when this was set; raise it as tests are added.
      thresholds: { statements: 54, branches: 52, functions: 48, lines: 55 },
    },
  },
});
