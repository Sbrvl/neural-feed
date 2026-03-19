import { describe, expect, it } from 'vitest';
import { sectionsShown, spyMargin, topmostSection } from './Dashboard';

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

describe('scroll-spy', () => {
  it('watches the top 35% of the viewport, in px', () => {
    expect(spyMargin(800)).toBe('0px 0px -520px 0px');
  });

  it('picks the first section in page order among all in the band', () => {
    const ids = ['overview', 'trend', 'sessions'] as const;
    expect(topmostSection(ids, new Set(['sessions', 'trend']))).toBe('trend');
    expect(topmostSection(ids, new Set())).toBeUndefined();
  });
});
