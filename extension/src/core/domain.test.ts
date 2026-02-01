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
  DesktopAppEventSchema,
  DomainSchema,
  FOCUS_BLOCK_MS,
  PageActivityEventSchema,
  VisitSchema,
  WORD_BUCKET_EDGES,
  wordBucket,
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
  scope: 'youtube',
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
  msByMode: {
    create: 0,
    deep_read: 0,
    learn: 0,
    scroll: 20_000,
    watch: 40_000,
    communicate: 0,
    other: 0,
  },
  msByCategory: { video: 60_000 },
  switches: 2,
  focusBlocks: [],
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
      scope: 'linkedin',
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
    const batch = (events: unknown[], scope = 'linkedin') => ({ scope, sentAt: 0, events });
    expect(BatchSchema.safeParse(batch([])).success).toBe(false);
    expect(
      BatchSchema.safeParse(batch(Array.from({ length: BATCH_MAX_EVENTS + 1 }, () => item)))
        .success,
    ).toBe(false);
    expect(BatchSchema.safeParse(batch([{ type: 'scroll', at: 0 }])).success).toBe(false);
    expect(BatchSchema.safeParse(batch([item], 'x')).success).toBe(false);
    expect(BatchSchema.safeParse(batch([impression], 'reddit')).success).toBe(false);
    expect(BatchSchema.safeParse(batch([item], 'web')).success).toBe(false);
    expect(BatchSchema.safeParse(batch([item], 'desktop')).success).toBe(false);
  });

  it('reject an impression with more attended time than its interval', () => {
    const result = BatchSchema.safeParse({
      scope: 'linkedin',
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

const activity = {
  type: 'activity',
  domain: 'example.co.uk',
  categoryHint: 'longform',
  startedAt: 1_000,
  endedAt: 61_000,
  msByMode: { deep_read: 50_000, other: 10_000 },
  keystrokeCount: 3,
  wordCount: 1_800,
} as const;

describe('whole-browser records', () => {
  it('accept registrable domains only, never URLs, paths, ports or uppercase', () => {
    for (const ok of ['example.com', 'bbc.co.uk', 'xn--80ak6aa92e.com', 'a-b.io'])
      expect(DomainSchema.safeParse(ok).success).toBe(true);
    for (const bad of [
      'https://example.com',
      'example.com/path',
      'example.com:8080',
      'Example.com',
      'localhost',
      '-bad.com',
      '',
    ])
      expect(DomainSchema.safeParse(bad).success).toBe(false);
  });

  it('accept a page activity batch on any site, with counts but no text', () => {
    const parsed = BatchSchema.parse({ scope: 'web', sentAt: 61_000, events: [activity] });
    expect(parsed.events[0]).not.toHaveProperty('text');
    expect(PageActivityEventSchema.safeParse({ ...activity, keystrokes: 'hello' }).success).toBe(
      true,
    );
    expect(PageActivityEventSchema.parse({ ...activity, keystrokes: 'hello' })).not.toHaveProperty(
      'keystrokes',
    );
  });

  it('reject activity with more mode time than its interval', () => {
    const tooLong = { ...activity, msByMode: { create: 40_000, deep_read: 30_000 } };
    expect(PageActivityEventSchema.safeParse(tooLong).success).toBe(false);
  });

  it('accept browser visits with a domain and desktop visits without one', () => {
    const visit = {
      id: 'v-1',
      domain: 'example.com',
      category: 'longform',
      day: '2026-12-19',
      startedAt: 0,
      endedAt: 120_000,
      msByMode: {
        create: 0,
        deep_read: 120_000,
        learn: 0,
        scroll: 0,
        watch: 0,
        communicate: 0,
        other: 0,
      },
      wordBucket: wordBucket(1_800),
      topic: 'science',
      source: 'browser',
    } as const;
    expect(VisitSchema.safeParse(visit).success).toBe(true);
    expect(VisitSchema.safeParse({ ...visit, source: 'desktop' }).success).toBe(false);
    const desktop = { ...visit, domain: undefined, source: 'desktop', category: 'work' };
    expect(VisitSchema.safeParse(desktop).success).toBe(true);
    expect(VisitSchema.safeParse({ ...visit, endedAt: 60_000 }).success).toBe(false);
    expect(VisitSchema.safeParse({ ...visit, wordBucket: WORD_BUCKET_EDGES.length }).success).toBe(
      false,
    );
  });

  it('accept desktop app intervals in order only', () => {
    const app = { type: 'app', appCategory: 'work', startedAt: 0, endedAt: 1 } as const;
    expect(DesktopAppEventSchema.safeParse(app).success).toBe(true);
    expect(DesktopAppEventSchema.safeParse({ ...app, endedAt: -1 }).success).toBe(false);
    expect(DesktopAppEventSchema.safeParse({ ...app, title: 'Secret.docx' })).toMatchObject({
      success: true,
      data: app,
    });
  });

  it('reject focus blocks shorter than 25 minutes in a rollup', () => {
    expect(DailyRollupSchema.safeParse({ ...rollup, focusBlocks: [FOCUS_BLOCK_MS] }).success).toBe(
      true,
    );
    expect(
      DailyRollupSchema.safeParse({ ...rollup, focusBlocks: [FOCUS_BLOCK_MS - 1] }).success,
    ).toBe(false);
  });
});

describe('wordBucket', () => {
  it('puts 600 words, the deep-read threshold, on an edge', () => {
    expect(wordBucket(599)).toBe(1);
    expect(wordBucket(600)).toBe(2);
    expect(wordBucket(0)).toBe(0);
    expect(wordBucket(1_000_000)).toBe(WORD_BUCKET_EDGES.length - 1);
    expect(() => wordBucket(-1)).toThrow(RangeError);
  });

  it('is monotonic', async () => {
    await fc.assert(
      fc.property(fc.nat(), fc.nat(), (a, b) => {
        expect(Math.sign(wordBucket(a) - wordBucket(b)) * Math.sign(a - b)).toBeGreaterThanOrEqual(
          0,
        );
      }),
    );
  });
});
