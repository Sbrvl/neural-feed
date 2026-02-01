import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  BATCH_MAX_EVENTS,
  BatchSchema,
  CATEGORIES,
  DailyRollupSchema,
  DesktopAppEventSchema,
  DomainSchema,
  DWELL_BUCKET_EDGES_MS,
  dwellBucket,
  eventSpan,
  FeedItemSchema,
  FOCUS_BLOCK_MS,
  hashHandle,
  ImpressionEventSchema,
  ImpressionSchema,
  isSensitiveCategory,
  ItemKeySchema,
  ItemSeenSchema,
  keyMatchesPlatform,
  LONGFORM_MIN_WORDS,
  MAX_CLOCK_SKEW_MS,
  MAX_VISIT_SEGMENTS,
  MIN_IMPRESSION_MS,
  PageActivityEventSchema,
  PLATFORMS,
  QUICK_SKIP_MS,
  segmentsInOrder,
  SENSITIVE_CATEGORIES,
  SessionSchema,
  VisitSchema,
  WORD_BUCKET_EDGES,
  wordBucket,
  type DailyRollup,
  type ModeSegment,
} from './domain';

const T = 1_700_000_000_000;

const item = {
  type: 'item',
  key: 'linkedin:urn:li:activity:7012',
  platform: 'linkedin',
  format: 'text',
  source: 'suggested',
  author: 'Ada Lovelace',
  text: 'A post about compilers.',
  at: T,
} as const;

const impression = {
  type: 'impression',
  id: 'imp-1',
  itemKey: 'linkedin:urn:li:activity:7012',
  source: 'suggested',
  startedAt: T,
  endedAt: T + 10_000,
  attendedMs: 8_000,
  expanded: true,
} as const;

const page = {
  type: 'page',
  id: 'page-1',
  state: 'feed',
  surfaceSource: 'suggested',
  at: T - 1_000,
} as const;

const activity = {
  type: 'activity',
  id: 'act-1',
  domain: 'example.co.uk',
  categoryHint: 'longform',
  segments: [
    { mode: 'deep_read', startedAt: T, endedAt: T + 50_000 },
    { mode: 'other', startedAt: T + 52_000, endedAt: T + 60_000 },
  ],
  keystrokeCount: 3,
  wordCount: 1_800,
  textSample: 'The opening paragraph of a long essay about rivers.',
} as const;

const batch = (events: readonly unknown[], scope = 'linkedin', sentAt = T + 11_000) => ({
  id: 'batch-1',
  scope,
  sentAt,
  events,
});

const rollup: DailyRollup = {
  day: '2026-12-19',
  scope: 'youtube',
  scoringVersion: '3.0.0',
  attendedMs: 60_000,
  impressions: 3,
  itemsSeen: 5,
  dwellHistogram: [2, 1, 0, 1, 0, 1, 0, 0, 0, 0, 0],
  msBySource: { followed: 10_000, suggested: 50_000, sponsored: 0, searched: 0, unknown: 0 },
  msByTopic: { music: 40_000, unclassified: 20_000 },
  msByFormat: { short_video: 60_000 },
  msByHour: Array.from({ length: 24 }, (_, hour) => (hour === 22 ? 60_000 : 0)),
  creatorMs: { [hashHandle('youtube', '@someone')]: 60_000 },
  sessionMs: [60_000],
  quickSkips: 3,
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

describe('feed records', () => {
  it('accept a feed item and reject one whose key names another platform', () => {
    const stored = { ...item, topic: 'technology', firstSeenAt: item.at };
    expect(FeedItemSchema.safeParse(stored).success).toBe(true);
    expect(FeedItemSchema.safeParse({ ...stored, platform: 'x' }).success).toBe(false);
  });

  it('never keep post text on a feed item', () => {
    const parsed = FeedItemSchema.parse({ ...item, topic: 'technology', firstSeenAt: item.at });
    expect(parsed).not.toHaveProperty('text');
  });

  it('keep the source of each impression, apart from the item', () => {
    const stored = { ...impression, sessionId: 's-1', platform: 'linkedin', day: '2026-12-19' };
    expect(ImpressionSchema.parse({ ...stored, source: 'searched' }).source).toBe('searched');
    const noSource = { ...stored, source: undefined };
    expect(ImpressionSchema.safeParse(noSource).success).toBe(false);
    expect(ImpressionSchema.safeParse({ ...stored, attendedMs: 10_001 }).success).toBe(false);
    expect(ImpressionSchema.safeParse({ ...stored, day: '19/12/2026' }).success).toBe(false);
  });

  it('report expansion on the impression event, and accept fast passes', () => {
    expect(ImpressionEventSchema.parse(impression).expanded).toBe(true);
    const fastPass = { ...impression, endedAt: T + 400, attendedMs: MIN_IMPRESSION_MS - 750 };
    expect(ImpressionEventSchema.safeParse(fastPass).success).toBe(true);
    const noExpanded = { ...impression, expanded: undefined };
    expect(ImpressionEventSchema.safeParse(noExpanded).success).toBe(false);
  });

  it('count fast passes on sessions', () => {
    const session = {
      id: 's-1',
      platform: 'tiktok',
      day: '2026-12-19',
      startedAt: 0,
      endedAt: 1_000,
      attendedMs: 1_000,
      impressions: 1,
      fastPasses: 4,
      intention: 'pass_time',
    };
    expect(SessionSchema.safeParse(session).success).toBe(true);
    expect(SessionSchema.safeParse({ ...session, fastPasses: -1 }).success).toBe(false);
    expect(SessionSchema.safeParse({ ...session, endedAt: -1 }).success).toBe(false);
    expect(SessionSchema.safeParse({ ...session, intention: 'doomscroll' }).success).toBe(false);
  });
});

describe('daily rollups', () => {
  it('accept a full rollup', () => {
    expect(DailyRollupSchema.parse(rollup)).toEqual(rollup);
  });

  it('count every item seen, fast passes included, in the histogram', () => {
    expect(DailyRollupSchema.safeParse({ ...rollup, itemsSeen: 4 }).success).toBe(false);
    expect(DailyRollupSchema.safeParse({ ...rollup, quickSkips: 6 }).success).toBe(false);
    expect(dwellBucket(QUICK_SKIP_MS - 1)).toBeLessThan(dwellBucket(QUICK_SKIP_MS));
  });

  it('reject missing sources, wrong bucket counts, too many creators and short focus blocks', () => {
    const noUnknown: Partial<DailyRollup['msBySource']> = { ...rollup.msBySource };
    delete noUnknown.unknown;
    expect(DailyRollupSchema.safeParse({ ...rollup, msBySource: noUnknown }).success).toBe(false);
    expect(DailyRollupSchema.safeParse({ ...rollup, msByHour: [0] }).success).toBe(false);
    expect(DailyRollupSchema.safeParse({ ...rollup, dwellHistogram: [5] }).success).toBe(false);
    const creators = Object.fromEntries(
      Array.from({ length: 51 }, (_, i) => [hashHandle('youtube', `c${i}`), 1]),
    );
    expect(DailyRollupSchema.safeParse({ ...rollup, creatorMs: creators }).success).toBe(false);
    expect(DailyRollupSchema.safeParse({ ...rollup, creatorMs: { '@raw': 1 } }).success).toBe(
      false,
    );
    expect(DailyRollupSchema.safeParse({ ...rollup, focusBlocks: [FOCUS_BLOCK_MS] }).success).toBe(
      true,
    );
    expect(
      DailyRollupSchema.safeParse({ ...rollup, focusBlocks: [FOCUS_BLOCK_MS - 1] }).success,
    ).toBe(false);
  });
});

describe('domains', () => {
  it('accept domain names only, never IPs, URLs, paths, ports or uppercase', () => {
    for (const ok of [
      'example.com',
      'bbc.co.uk',
      'xn--80ak6aa92e.com',
      'a-b.io',
      'xn--e1afmkfd.xn--p1ai',
    ])
      expect(DomainSchema.safeParse(ok).success).toBe(true);
    for (const bad of [
      '192.168.1.10',
      '10.0.0.1',
      '[::1]',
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
});

describe('sensitive categories', () => {
  it('are banking, health and adult, and are categories', () => {
    expect([...SENSITIVE_CATEGORIES].sort()).toEqual(['adult', 'banking', 'health']);
    for (const category of SENSITIVE_CATEGORIES) expect(CATEGORIES).toContain(category);
    expect(isSensitiveCategory('banking')).toBe(true);
    expect(isSensitiveCategory('news')).toBe(false);
  });
});

describe('mode segments', () => {
  const seg = (startedAt: number, endedAt: number): ModeSegment => ({
    mode: 'other',
    startedAt,
    endedAt,
  });

  it('must be ordered and non-overlapping', () => {
    expect(segmentsInOrder([seg(0, 10), seg(10, 20), seg(25, 30)])).toBe(true);
    expect(segmentsInOrder([seg(0, 10), seg(5, 20)])).toBe(false);
    expect(segmentsInOrder([])).toBe(true);
  });

  it('accept any sorted list of disjoint segments', async () => {
    await fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 1, max: 10_000 }), { minLength: 2, maxLength: 40 }),
        (cuts) => {
          const points = [...new Set(cuts)].sort((a, b) => a - b);
          const segments = points.slice(1).map((end, i) => seg(points[i] ?? 0, end));
          expect(segmentsInOrder(segments)).toBe(true);
          expect(segmentsInOrder([...segments].reverse())).toBe(segments.length < 2);
        },
      ),
    );
  });
});

describe('whole-browser records', () => {
  const visit = {
    id: 'v-1',
    domain: 'example.com',
    category: 'longform',
    day: '2026-12-19',
    startedAt: T,
    endedAt: T + 120_000,
    segments: [
      { mode: 'deep_read', startedAt: T, endedAt: T + 100_000 },
      { mode: 'create', startedAt: T + 100_000, endedAt: T + 120_000 },
    ],
    wordBucket: wordBucket(1_800),
    topic: 'science',
    source: 'browser',
  } as const;

  it('accept browser visits with a domain and desktop visits without one', () => {
    expect(VisitSchema.safeParse(visit).success).toBe(true);
    expect(VisitSchema.safeParse({ ...visit, source: 'desktop' }).success).toBe(false);
    const desktop = { ...visit, domain: undefined, source: 'desktop', category: 'work' };
    expect(VisitSchema.safeParse(desktop).success).toBe(true);
  });

  it('reject visits whose segments overlap, leave the visit or exceed the cap', () => {
    const overlapping = [visit.segments[1], visit.segments[0]];
    expect(VisitSchema.safeParse({ ...visit, segments: overlapping }).success).toBe(false);
    expect(VisitSchema.safeParse({ ...visit, endedAt: T + 60_000 }).success).toBe(false);
    expect(VisitSchema.safeParse({ ...visit, segments: [] }).success).toBe(false);
    const many = Array.from({ length: MAX_VISIT_SEGMENTS + 1 }, (_, i) => ({
      mode: 'other',
      startedAt: T + i * 2,
      endedAt: T + i * 2 + 1,
    }));
    expect(VisitSchema.safeParse({ ...visit, endedAt: T + 10_000, segments: many }).success).toBe(
      false,
    );
    expect(VisitSchema.safeParse({ ...visit, wordBucket: WORD_BUCKET_EDGES.length }).success).toBe(
      false,
    );
  });

  it('accept page activity with counts, segments and a long-form text sample', () => {
    const parsed = PageActivityEventSchema.parse({ ...activity, keystrokes: 'hello' });
    expect(parsed).not.toHaveProperty('keystrokes');
    expect(BatchSchema.safeParse(batch([activity], 'web', T + 60_000)).success).toBe(true);
  });

  it('send text samples from long-form pages only, capped at 500 characters', () => {
    const short = { ...activity, wordCount: LONGFORM_MIN_WORDS - 1 };
    expect(PageActivityEventSchema.safeParse(short).success).toBe(false);
    const noCount = { ...activity, wordCount: undefined };
    expect(PageActivityEventSchema.safeParse(noCount).success).toBe(false);
    const long = { ...activity, textSample: 'a'.repeat(501) };
    expect(PageActivityEventSchema.safeParse(long).success).toBe(false);
    const noSample = { ...activity, textSample: undefined };
    expect(PageActivityEventSchema.safeParse({ ...noSample, wordCount: 10 }).success).toBe(true);
  });

  it('reject activity with overlapping segments', () => {
    const overlapping = [
      { mode: 'create', startedAt: T, endedAt: T + 40_000 },
      { mode: 'deep_read', startedAt: T + 30_000, endedAt: T + 60_000 },
    ];
    expect(PageActivityEventSchema.safeParse({ ...activity, segments: overlapping }).success).toBe(
      false,
    );
  });

  it('accept desktop app intervals with a mode and an id, never a title', () => {
    const app = {
      type: 'app',
      id: 'app-1',
      appCategory: 'work',
      mode: 'create',
      startedAt: 0,
      endedAt: 1,
    } as const;
    expect(DesktopAppEventSchema.safeParse(app).success).toBe(true);
    expect(DesktopAppEventSchema.safeParse({ ...app, endedAt: 0 }).success).toBe(false);
    const noMode = { ...app, mode: undefined };
    expect(DesktopAppEventSchema.safeParse(noMode).success).toBe(false);
    expect(DesktopAppEventSchema.parse({ ...app, title: 'Secret.docx' })).toEqual(app);
  });
});

describe('batches', () => {
  it('accept a mixed feed batch with ids on every event', () => {
    const parsed = BatchSchema.parse(batch([page, item, impression], 'linkedin', T + 60_000));
    expect(parsed.events).toHaveLength(3);
    expect(BatchSchema.safeParse({ ...batch([page]), id: undefined }).success).toBe(false);
    expect(BatchSchema.safeParse(batch([{ ...page, id: undefined }])).success).toBe(false);
  });

  it('cap transient text at 500 characters', () => {
    expect(ItemSeenSchema.safeParse({ ...item, text: 'a'.repeat(500) }).success).toBe(true);
    expect(ItemSeenSchema.safeParse({ ...item, text: 'a'.repeat(501) }).success).toBe(false);
  });

  it('reject empty, oversized, unknown, expand or cross-platform batches', () => {
    expect(BatchSchema.safeParse(batch([])).success).toBe(false);
    expect(
      BatchSchema.safeParse(batch(Array.from({ length: BATCH_MAX_EVENTS + 1 }, () => item)))
        .success,
    ).toBe(false);
    expect(BatchSchema.safeParse(batch([{ type: 'scroll', at: T }])).success).toBe(false);
    expect(
      BatchSchema.safeParse(batch([{ type: 'expand', impressionId: 'imp-1', at: T }])).success,
    ).toBe(false);
    expect(BatchSchema.safeParse(batch([item], 'x')).success).toBe(false);
    expect(BatchSchema.safeParse(batch([impression], 'reddit')).success).toBe(false);
    expect(BatchSchema.safeParse(batch([item], 'web')).success).toBe(false);
    expect(BatchSchema.safeParse(batch([item], 'desktop')).success).toBe(false);
  });

  it('reject events that happen after the batch was sent, beyond the clock skew', () => {
    expect(BatchSchema.safeParse(batch([item], 'linkedin', T - MAX_CLOCK_SKEW_MS)).success).toBe(
      true,
    );
    expect(
      BatchSchema.safeParse(batch([item], 'linkedin', T - MAX_CLOCK_SKEW_MS - 1)).success,
    ).toBe(false);
  });

  it('reject an impression with more attended time than its interval', () => {
    expect(BatchSchema.safeParse(batch([{ ...impression, attendedMs: 10_001 }])).success).toBe(
      false,
    );
  });

  it('span every event from its first to its last instant', () => {
    expect(eventSpan(item)).toEqual({ from: T, to: T });
    expect(eventSpan(impression)).toEqual({ from: T, to: T + 10_000 });
    expect(eventSpan(PageActivityEventSchema.parse(activity))).toEqual({ from: T, to: T + 60_000 });
  });
});

describe('dwellBucket', () => {
  it('puts each edge in its own bucket and fast passes in bucket 0', () => {
    DWELL_BUCKET_EDGES_MS.forEach((edge, index) => {
      expect(dwellBucket(edge)).toBe(index);
    });
    expect(dwellBucket(MIN_IMPRESSION_MS - 1)).toBe(0);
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

describe('wordBucket', () => {
  it('puts 600 words, the long-form threshold, on an edge', () => {
    expect(wordBucket(LONGFORM_MIN_WORDS - 1)).toBe(1);
    expect(wordBucket(LONGFORM_MIN_WORDS)).toBe(2);
    expect(wordBucket(0)).toBe(0);
    expect(wordBucket(1_000_000)).toBe(WORD_BUCKET_EDGES.length - 1);
    expect(() => wordBucket(-1)).toThrow(RangeError);
  });

  it('is monotonic', async () => {
    await fc.assert(
      fc.property(fc.nat(), fc.nat(), (a, b) => {
        const [low, high] = a <= b ? [a, b] : [b, a];
        expect(wordBucket(low)).toBeLessThanOrEqual(wordBucket(high));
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
