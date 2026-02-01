import axe from 'axe-core';
import { expect } from 'vitest';

/**
 * Runs axe on a rendered component. Colour contrast is checked by docs/design/palette-check.mjs
 * instead, because jsdom computes no styles.
 */
export async function expectAccessible(container: Element): Promise<void> {
  const result = await axe.run(container, {
    rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
  });
  expect(
    result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);
}
