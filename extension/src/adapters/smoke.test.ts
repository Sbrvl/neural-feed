// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { hashHandle } from '@neuralfeed/core/domain';
import { FEED_ADAPTERS, feedAdapterFor } from './feed';
import home from './linkedin/fixtures/foryou.html?raw';
import { smokeReport } from './smoke';
import { pageAt } from './test-dom';

describe('feed adapter registry', () => {
  it('has one adapter per platform and finds it by host', () => {
    expect(FEED_ADAPTERS.map((adapter) => adapter.platform)).toEqual([
      'youtube',
      'tiktok',
      'instagram',
      'linkedin',
      'x',
      'reddit',
    ]);
    expect(feedAdapterFor(new URL('https://www.reddit.com/r/maps/'))?.platform).toBe('reddit');
    expect(feedAdapterFor(new URL('https://x.com/settings'))?.platform).toBe('x');
    expect(feedAdapterFor(new URL('https://example.com/'))).toBeUndefined();
  });
});

describe('smokeReport', () => {
  it('counts items, sources and formats without printing text', () => {
    const report = smokeReport(pageAt('https://www.linkedin.com/feed/foryou/', home));
    expect(report).toMatchObject({
      platform: 'linkedin',
      feedPage: true,
      surfaceSource: 'suggested',
      items: 6,
      unidentified: 2,
      bySource: { followed: 1, suggested: 2, sponsored: 1 },
      byFormat: { text: 1, long_video: 1, document: 1, image: 1 },
      withAuthor: 4,
      withMedia: 0,
    });
    expect(report?.samples[0]).toEqual({
      key: 'linkedin:expandedK1aZ9fakeKeyNetwork',
      source: 'followed',
      format: 'text',
      authorHash: hashHandle('linkedin', 'in/ada-example'),
      mediaMs: undefined,
      textChars: 69,
      expanded: false,
    });
    expect(JSON.stringify(report)).not.toContain('offline mode');
    expect(JSON.stringify(report)).not.toContain('ada-example');
  });

  it('reports nothing on sites without an adapter', () => {
    expect(smokeReport(pageAt('https://example.com/', '<p>hi</p>'))).toBeNull();
  });
});
