import { describe, expect, it } from 'vitest';
import { unlistedCategories } from './domains';
import { adapterForHost } from './platform-adapters';
import { fakeAdapter } from './test-harness';

describe('category fallback and adapter lookup', () => {
  it('lists no categories', () => {
    expect(unlistedCategories.category('example.com')).toBeNull();
  });

  it('picks the adapter for a platform host only', () => {
    expect(adapterForHost([fakeAdapter], 'www.youtube.com')).toBe(fakeAdapter);
    expect(adapterForHost([fakeAdapter], 'm.youtube.com')).toBe(fakeAdapter);
    expect(adapterForHost([fakeAdapter], 'x.com')).toBeNull();
    expect(adapterForHost([fakeAdapter], 'example.com')).toBeNull();
  });
});
