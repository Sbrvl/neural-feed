import { describe, expect, it } from 'vitest';
import { feedAdapterFor } from '../adapters/feed';
import { PLATFORMS } from '@neuralfeed/core/domain';
import { PLATFORM_ORIGINS } from '@neuralfeed/core/hosts';
import { unlistedCategories } from './domains';

describe('category fallback', () => {
  it('lists no categories', () => {
    expect(unlistedCategories.category('example.com')).toBeNull();
  });
});

describe('adapters for granted platforms', () => {
  it.each(PLATFORMS)('%s resolves its adapter on every origin it can be granted', (platform) => {
    for (const origin of PLATFORM_ORIGINS[platform])
      expect(feedAdapterFor(new URL(origin.replace('*', '')))?.platform).toBe(platform);
  });

  it('has no adapter on other sites', () => {
    expect(feedAdapterFor(new URL('https://example.com/'))).toBeUndefined();
  });
});
