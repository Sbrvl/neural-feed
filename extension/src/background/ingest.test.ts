import { describe, expect, it, vi } from 'vitest';
import { ZodError } from 'zod';
import { MAX_CLOCK_SKEW_MS, RAW_RETENTION_MS } from '@neuralfeed/core/domain';
import { IngestRejected, MAX_EVENT_CHARS, validateBatch, wellFormedEvents } from './ingest';

const NOW = 1_800_000_000_000;

const ingest = (data: unknown, url: string | undefined, now: number) => ({
  accepted: validateBatch(data, url, now).events.length,
});

const page = (at = NOW - 1_000) =>
  ({ type: 'page', id: `p-${at}`, state: 'feed', surfaceSource: 'suggested', at }) as const;

const activity = (domain: string, at = NOW - 60_000) =>
  ({
    type: 'activity',
    id: `a-${domain}`,
    domain,
    segments: [{ mode: 'other', startedAt: at, endedAt: at + 30_000 }],
    keystrokeCount: 0,
  }) as const;

const batch = (scope: string, events: readonly unknown[], sentAt = NOW) => ({
  id: 'batch-1',
  scope,
  sentAt,
  events,
});

describe('validateBatch', () => {
  it('accepts a feed batch from its platform, mobile variants included', () => {
    const feed = batch('youtube', [page(), activity('youtube.com')]);
    expect(ingest(feed, 'https://www.youtube.com/shorts/abc', NOW)).toEqual({ accepted: 2 });
    expect(ingest(feed, 'https://m.youtube.com/', NOW)).toEqual({ accepted: 2 });
  });

  it('accepts a web batch whose activity names the page registrable domain', () => {
    const web = batch('web', [activity('bbc.co.uk')]);
    expect(ingest(web, 'https://news.bbc.co.uk/article', NOW)).toEqual({ accepted: 1 });
  });

  it('rejects a youtube batch that claims activity on chase.com', () => {
    const forged = batch('youtube', [activity('chase.com')]);
    expect(() => ingest(forged, 'https://www.youtube.com/', NOW)).toThrow(IngestRejected);
  });

  it('rejects a platform batch sent from another site', () => {
    const forged = batch('youtube', [page()]);
    expect(() => ingest(forged, 'https://www.reddit.com/', NOW)).toThrow(IngestRejected);
    expect(() => ingest(forged, 'https://youtube.com.evil.example/', NOW)).toThrow(IngestRejected);
  });

  it('rejects web activity naming another domain', () => {
    expect(() =>
      ingest(batch('web', [activity('chase.com')]), 'https://example.com/', NOW),
    ).toThrow(IngestRejected);
    expect(() =>
      ingest(batch('web', [activity('evil.example')]), 'https://example.com/', NOW),
    ).toThrow(IngestRejected);
  });

  it('reduces the page host the content script sends to its registrable domain', () => {
    const parsed = validateBatch(
      batch('web', [activity('acme-secret-project.slack.com')]),
      'https://acme-secret-project.slack.com/',
      NOW,
    );
    expect(parsed.events[0]).toMatchObject({ type: 'activity', domain: 'slack.com' });
  });

  it('validates what wellFormedEvents kept once it dropped malformed and oversize events', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const oversize = { ...page(NOW - 3_000), padding: 'x'.repeat(MAX_EVENT_CHARS) };
    const mixed = batch('youtube', [page(), { ...page(NOW - 2_000), id: '' }, oversize]);
    const { data, kept, dropped } = wellFormedEvents(mixed);
    expect({ kept, dropped }).toEqual({ kept: 1, dropped: 2 });
    expect(ingest(data, 'https://www.youtube.com/', NOW)).toEqual({ accepted: 1 });
    expect(warn).toHaveBeenCalledOnce();
  });

  it('leaves data without an events array for validateBatch to refuse', () => {
    expect(wellFormedEvents('not a batch')).toEqual({ data: 'not a batch', kept: 0, dropped: 0 });
    expect(wellFormedEvents({ events: 'x' })).toEqual({
      data: { events: 'x' },
      kept: 0,
      dropped: 0,
    });
  });

  it('rejects batches without a sending page or from an IP', () => {
    const web = batch('web', [activity('example.com')]);
    expect(() => ingest(web, undefined, NOW)).toThrow(IngestRejected);
    expect(() => ingest(web, 'not a url', NOW)).toThrow(IngestRejected);
    expect(() => ingest(web, 'http://192.168.1.10/', NOW)).toThrow(IngestRejected);
  });

  it('rejects times in the future or older than retention', () => {
    const url = 'https://www.youtube.com/';
    const ahead = NOW + MAX_CLOCK_SKEW_MS + 1;
    expect(() => ingest(batch('youtube', [page(ahead)], ahead), url, NOW)).toThrow(IngestRejected);
    expect(() => ingest(batch('youtube', [page(NOW)], ahead), url, NOW)).toThrow(IngestRejected);
    const old = NOW - RAW_RETENTION_MS - 1;
    expect(() => ingest(batch('youtube', [page(old)]), url, NOW)).toThrow(IngestRejected);
    expect(ingest(batch('youtube', [page(NOW + MAX_CLOCK_SKEW_MS)]), url, NOW)).toEqual({
      accepted: 1,
    });
  });

  it('rejects malformed batches with a ZodError', () => {
    const url = 'https://www.youtube.com/';
    expect(() => ingest(batch('youtube', []), url, NOW)).toThrow(ZodError);
    expect(() => ingest('not a batch', url, NOW)).toThrow(ZodError);
  });

  it('returns only parsed fields, never extra data from the page', () => {
    const extra = {
      ...batch('web', [{ ...activity('example.com'), url: 'https://example.com/secret' }]),
      cookie: 'x',
    };
    const parsed = validateBatch(extra, 'https://example.com/', NOW);
    expect(parsed).not.toHaveProperty('cookie');
    expect(parsed.events[0]).not.toHaveProperty('url');
  });
});
