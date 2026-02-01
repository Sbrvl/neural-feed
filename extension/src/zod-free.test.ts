import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Pages import these to read and show; zod loads only when the user changes something (spec §18).
const ZOD_FREE = [
  'focus/items.ts',
  'focus/origins.ts',
  'focus/block-page.ts',
  'nudges/items.ts',
  'background/tracking-item.ts',
  'entrypoints/dashboard/writes.ts',
  'entrypoints/dashboard/useStored.ts',
  'entrypoints/dashboard/platforms.ts',
  'entrypoints/blocked/actions.ts',
];

describe('zod-free modules', () => {
  it.each(ZOD_FREE)('%s loads no schema module up front', (path) => {
    const source = readFileSync(new URL(path, import.meta.url), 'utf8');
    expect(source).not.toMatch(/from 'zod'/);
    expect(source).not.toMatch(
      /^import (?!type)[^;]*from '[^']*(?:\/store|\/schema|\/rules|\/scopes|core\/domain|core\/hosts)'/m,
    );
  });
});
