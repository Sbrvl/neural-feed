import { describe, expect, it } from 'vitest';
import { bundledCategories } from './categories';

describe('bundledCategories', () => {
  it('names listed sites, sensitive ones included, and leaves unknown sites to page signals', () => {
    expect(bundledCategories.category('chase.com')).toBe('banking');
    expect(bundledCategories.category('youtube.com')).not.toBeNull();
    expect(bundledCategories.category('unknown-site-for-tests.org')).toBeNull();
    expect(bundledCategories.category('localhost')).toBeNull();
  });
});
