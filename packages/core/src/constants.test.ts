import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Screens import these modules; zod would add about 50 kB gzipped to every route (spec §18).
const ZOD_FREE = [
  'constants.ts',
  'labels.ts',
  'time.ts',
  'compare.ts',
  'readout.ts',
  'metrics/registry.ts',
  'metrics/types.ts',
  'rollup/merge.ts',
];

describe('zod-free modules', () => {
  it.each(ZOD_FREE)('%s imports neither zod nor domain values', (path) => {
    const source = readFileSync(new URL(path, import.meta.url), 'utf8');
    expect(source).not.toMatch(/from 'zod'/);
    expect(source).not.toMatch(/^import (?!type)[^;]*from '\.\.?\/domain'/m);
  });
});
