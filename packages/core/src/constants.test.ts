import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isDomain } from './constants';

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
  'goals.ts',
  'hosts.ts',
];

describe('zod-free modules', () => {
  it.each(ZOD_FREE)('%s imports neither zod nor domain values', (path) => {
    const source = readFileSync(new URL(path, import.meta.url), 'utf8');
    expect(source).not.toMatch(/from 'zod'/);
    expect(source).not.toMatch(/^import (?!type)[^;]*from '\.\.?\/domain'/m);
  });
});

describe('isDomain', () => {
  it.each(['example.com', 'news.bbc.co.uk', 'xn--bcher-kva.example', 'a-b.io'])(
    'accepts %s',
    (d) => {
      expect(isDomain(d)).toBe(true);
    },
  );
  it.each([
    '',
    'Example.com',
    'localhost',
    '-a.com',
    'a..com',
    'https://a.com',
    `${'a'.repeat(250)}.com`,
  ])('refuses %s', (d) => {
    expect(isDomain(d)).toBe(false);
  });
});
