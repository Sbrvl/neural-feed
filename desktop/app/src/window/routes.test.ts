import { describe, expect, it } from 'vitest';
import { routeOf } from './routes';

describe('routeOf', () => {
  it('reads the route, and falls back to Today', () => {
    expect(routeOf('limits')).toBe('limits');
    expect(routeOf('share')).toBe('today');
    expect(routeOf(undefined)).toBe('today');
  });
});
