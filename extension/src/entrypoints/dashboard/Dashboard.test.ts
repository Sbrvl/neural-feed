import { describe, expect, it } from 'vitest';
import { sectionsShown } from './Dashboard';

describe('section index', () => {
  it('links only to sections that are on the page', () => {
    expect(sectionsShown(false, true, 0)).toEqual(['overview', 'about']);
    expect(sectionsShown(false, false, 0)).toEqual(['about']);
    expect(sectionsShown(true, false, 47)).toEqual([
      'overview',
      'trend',
      'sessions',
      'session',
      'about',
      'data',
    ]);
  });
});
