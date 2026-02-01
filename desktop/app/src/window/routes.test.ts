import { expect, it } from 'vitest';
import { parseRoute } from './routes';

it('reads routes from the hash and falls back to Today', () => {
  expect(parseRoute('#/focus')).toBe('focus');
  expect(parseRoute('#settings')).toBe('settings');
  expect(parseRoute('')).toBe('today');
  expect(parseRoute('#/nowhere')).toBe('today');
});
