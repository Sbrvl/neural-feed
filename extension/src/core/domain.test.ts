import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  BATCH_MAX_EVENTS,
  BatchSchema,
  DailyRollupSchema,
  DWELL_BUCKET_EDGES_MS,
  dwellBucket,
  FeedItemSchema,
  hashHandle,
  ImpressionSchema,
  ItemKeySchema,
  ItemSeenSchema,
  keyMatchesPlatform,
  PLATFORMS,
  QUICK_SKIP_MS,
  SessionSchema,
  type DailyRollup,
} from './domain';

const item = {
  type: 'item',
  key: 'linkedin:urn:li:activity:7012',
  platform: 'linkedin',
  format: 'text',
  source: 'suggested',
  author: 'Ada Lovelace',
  text: 'A post about compilers.',
  at: 1_700_000_000_000,
} as const;

const impression = {
  type: 'impression',
  id: 'imp-1',
  itemKey: 'linkedin:urn:li:activity:7012',
  startedAt: 1_700_000_000_000,
  endedAt: 1_700_000_010_000,
  attendedMs: 8_000,
} as const;

const rollup: DailyRollup = {
  day: '2026-12-19',
  platform: 'youtube',
  scoringVersion: '3.0.0',
  attendedMs: 60_000,
  impressions: 3,
  dwellHistogram: [0, 1, 0, 1, 0, 1, 0, 0, 0, 0, 0],
  msBySource: { followed: 10_000, suggested: 50_000, sponsored: 0, searched: 0, unknown: 0 },
  msByTopic: { music: 40_000, unclassified: 20_000 },
  msByFormat: { short_video: 60_000 },
  msByHour: Array.from({ length: 24 }, (_, hour) => (hour === 22 ? 60_000 : 0)),
  creatorMs: { [hashHandle('youtube', '@someone')]: 60_000 },
  sessionMs: [60_000],
  quickSkips: 1,
  afterBedtimeMs: 0,
};

describe('item keys', () => {
  it('accept platform-prefixed ids only', () => {
    expect(ItemKeySchema.safeParse('youtube:dQw4w9WgXcQ').success).toBe(true);
    expect(ItemKeySchema.safeParse('x:1789').success).toBe(true);
    expect(ItemKeySchema.safeParse('myspace:1').success).toBe(false);
    expect(ItemKeySchema.safeParse('youtube:').success).toBe(false);
    expect(ItemKeySchema.safeParse(`youtube:${'a'.repeat(201)}`).success).toBe(false);
  });

  it('match their own platform', () => {
    expect(keyMatchesPlatform('reddit:t3_abc', 'reddit')).toBe(true);
    expect(keyMatchesPlatform('x:1', 'youtube')).toBe(false);
  });
});

describe('stored records', () => {
  it('accept a feed item and reject one whose key names another platform', () => {
    const stored = { ...item, topic: 'technology', firstSeenAt: item.at };
    expect(FeedItemSchema.safeParse(stored).success).toBe(true);
    expect(FeedItemSchema.safeParse({ ...stored, platform: 'x' }).success).toBe(false);
  });

  it('never keep post text on a feed item', () => {
    const parsed = FeedItemSchema.parse({ ...item, topic: 'technology', firstSeenAt: item.at });
    expect(parsed).not.toHaveProperty('text');
  });

  it('reject impressions and sessions with more attended time than wall-clock time', () => {
    const stored = {
      ...impression,
      sessionId: 's-1',
      platform: 'linkedin',
      day: '2026-12-19',
      expanded: false,
    };
    expect(ImpressionSchema.safeParse(stored).success).toBe(true);
    expect(ImpressionSchema.safeParse({ ...stored, attendedMs: 10_001 }).success).toBe(false);
    expect(ImpressionSchema.safeParse({ ...stored, day: '19/12/2026' }).success).toBe(false);

    const session = {
      id: 's-1',
      platform: 'tiktok',
      day: '2026-12-19',
      startedAt: 0,
      endedAt: 1_000,
      attendedMs: 1_000,
      impressions: 1,
      intention: 'pass_time',
    };
    expect(SessionSchema.safeParse(session).success).toBe(true);
    expect(SessionSchema.safeParse({ ...session, endedAt: -1 }).success).toBe(false);
    expect(SessionSchema.safeParse({ ...session, intention: 'doomscroll' }).success).toBe(false);
  });

  it('accept a full daily rollup', () => {
    expect(DailyRollupSchema.parse(rollup)).toEqual(rollup);
  });

  it('reject rollups with missing sources, the wrong bucket count, or too many creators', () => {
    const noUnknown = { ...rollup.msBySource } as Partial<DailyRollup['msBySource']>;
    delete noUnknown.unknown;
    expect(DailyRollupSchema.safeParse({ ...rollup, msBySource: noUnknown }).success).toBe(false);
    expect(DailyRollupSchema.safeParse({ ...rollup, msByHour: [0] }).success).toBe(false);
    expect(DailyRollupSchema.safeParse({ ...rollup, dwellHistogram: [1] }).success).toBe(false);
    const creators = Object.fromEntries(
      Array.from({ length: 51 }, (_, i) => [hashHandle('youtube', `c${i}`), 1]),
    );
    expect(DailyRollupSchema.safeParse({ ...rollup, creatorMs: creators }).success).toBe(false);
    expect(DailyRollupSchema.safeParse({ ...rollup, creatorMs: { '@raw': 1 } }).success).toBe(
      false,
    );
  });
});

describe('content events', () => {
  it('cap transient text at 500 characters', () => {
    expect(ItemSeenSchema.safeParse({ ...item, text: 'a'.repeat(500) }).success).toBe(true);
    expect(ItemSeenSchema.safeParse({ ...item, text: 'a'.repeat(501) }).success).toBe(false);
  });

  it('accept a mixed batch', () => {
    const batch = {
      platform: 'linkedin',
      sentAt: 1_700_000_011_000,
      events: [
        { type: 'page', state: 'feed', surfaceSource: 'suggested', at: 1_699_999_999_000 },
        item,
        impression,
        { type: 'expand', impressionId: 'imp-1', at: 1_700_000_005_000 },
      ],
    };
    expect(BatchSchema.parse(batch).events).toHaveLength(4);
  });

  it('reject empty, oversized, unknown or cross-platform batches', () => {
    const batch = (events: unknown[], platform = 'linkedin') => ({ platform, sentAt: 0, events });
    expect(BatchSchema.safeParse(batch([])).success).toBe(false);
    expect(
      BatchSchema.safeParse(batch(Array.from({ length: BATCH_MAX_EVENTS + 1 }, () => item)))
        .success,
    ).toBe(false);
    expect(BatchSchema.safeParse(batch([{ type: 'scroll', at: 0 }])).success).toBe(false);
    expect(BatchSchema.safeParse(batch([item], 'x')).success).toBe(false);
    expect(BatchSchema.safeParse(batch([impression], 'reddit')).success).toBe(false);
  });

  it('reject an impression with more attended time than its interval', () => {
    const result = BatchSchema.safeParse({
      platform: 'linkedin',
      sentAt: 0,
      events: [{ ...impression, attendedMs: 10_001 }],
    });
    expect(result.success).toBe(false);
  });
});

describe('dwellBucket', () => {
  it('puts each edge in its own bucket and quick skips below the 3 s edge', () => {
    DWELL_BUCKET_EDGES_MS.forEach((edge, index) => {
      expect(dwellBucket(edge)).toBe(index);
    });
    expect(dwellBucket(999)).toBe(0);
    expect(dwellBucket(QUICK_SKIP_MS - 1)).toBeLessThan(dwellBucket(QUICK_SKIP_MS));
    expect(dwellBucket(86_400_000)).toBe(DWELL_BUCKET_EDGES_MS.length - 1);
  });

  it('rejects negative and missing dwell', () => {
    expect(() => dwellBucket(-1)).toThrow(RangeError);
    expect(() => dwellBucket(Number.NaN)).toThrow(RangeError);
  });

  it('is monotonic and brackets its input', async () => {
    await fc.assert(
      fc.property(fc.nat(), fc.nat(), (a, b) => {
        const [low, high] = a <= b ? [a, b] : [b, a];
        expect(dwellBucket(low)).toBeLessThanOrEqual(dwellBucket(high));
        const bucket = dwellBucket(low);
        expect(DWELL_BUCKET_EDGES_MS[bucket]).toBeLessThanOrEqual(low);
        expect(DWELL_BUCKET_EDGES_MS[bucket + 1] ?? Infinity).toBeGreaterThan(low);
      }),
    );
  });
});

describe('hashHandle', () => {
  it('is stable, ignores case and surrounding space, and separates platforms', () => {
    expect(hashHandle('tiktok', '@Someone')).toBe(hashHandle('tiktok', ' @someone '));
    expect(hashHandle('tiktok', '@someone')).not.toBe(hashHandle('instagram', '@someone'));
    expect(hashHandle('x', 'a')).not.toBe(hashHandle('x', 'b'));
  });

  it('always returns 14 hex digits', async () => {
    await fc.assert(
      fc.property(fc.constantFrom(...PLATFORMS), fc.string(), (platform, handle) => {
        expect(hashHandle(platform, handle)).toMatch(/^[0-9a-f]{14}$/);
      }),
    );
  });

  it('does not collide on a thousand distinct handles', () => {
    const hashes = new Set(Array.from({ length: 1_000 }, (_, i) => hashHandle('x', `user${i}`)));
    expect(hashes.size).toBe(1_000);
  });
});
