import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  DailyRollupSchema,
  FOCUS_BLOCK_MS,
  hashHandle,
  MODES,
  VisitSchema,
  type FeedItem,
  type Impression,
  type ItemKey,
  type Mode,
  type ModeSegment,
  type Session,
  type Visit,
} from '../domain';
import { dayKey, type DayKey } from '../time';
import {
  buildDailyRollups,
  scopeForDomain,
  visitsFromAppEvent,
  type DayRecords,
  type RollupSettings,
} from './build';
import { DEFAULT_BEDTIME_MINUTE } from './clock';

const MINUTE = 60_000;
const DAY: DayKey = '2026-12-01';
const UTC: RollupSettings = { timeZone: 'UTC', bedtimeMinute: DEFAULT_BEDTIME_MINUTE };
const at = (time: string, day: string = DAY) => Date.parse(`${day}T${time}:00Z`);

let ids = 0;
/** A browser visit of one segment covering the whole interval. */
function visit(start: number, minutes: number, mode: Mode, extra: Partial<Visit> = {}): Visit {
  const endedAt = start + minutes * MINUTE;
  return {
    id: `v${ids++}`,
    domain: 'example.com',
    category: 'other',
    day: DAY,
    startedAt: start,
    endedAt,
    segments: [{ mode, startedAt: start, endedAt }],
    source: 'browser',
    ...extra,
  };
}

function desktop(start: number, minutes: number, mode: Mode): Visit {
  const made = visit(start, minutes, mode, { category: 'work', source: 'desktop' });
  delete made.domain;
  return made;
}

const none: DayRecords = { impressions: [], items: new Map(), sessions: [], visits: [] };

describe('scopeForDomain', () => {
  it('maps feed domains to their platform and the rest to web', () => {
    expect(scopeForDomain('youtube.com')).toBe('youtube');
    expect(scopeForDomain('x.com')).toBe('x');
    expect(scopeForDomain('linkedin.com')).toBe('linkedin');
    expect(scopeForDomain('reddit.com')).toBe('reddit');
    expect(scopeForDomain('example.co.uk')).toBe('web');
  });
});

describe('visitsFromAppEvent', () => {
  const event = (startedAt: number, endedAt: number) => ({
    type: 'app' as const,
    id: 'app-1',
    appCategory: 'work' as const,
    mode: 'create' as const,
    startedAt,
    endedAt,
  });

  it('gives the interval to the event mode, on the feed day it started', () => {
    const [made, ...rest] = visitsFromAppEvent(
      event(at('03:30', '2026-12-02'), at('03:45', '2026-12-02')),
      'UTC',
    );
    expect(rest).toEqual([]);
    expect(made).toMatchObject({ id: 'app-1', day: DAY, source: 'desktop', category: 'work' });
    expect(made?.segments).toEqual([
      { mode: 'create', startedAt: at('03:30', '2026-12-02'), endedAt: at('03:45', '2026-12-02') },
    ]);
    expect(VisitSchema.safeParse(made).success).toBe(true);
  });

  it('splits at the 04:00 rollover', () => {
    const parts = visitsFromAppEvent(
      event(at('03:30', '2026-12-02'), at('04:30', '2026-12-02')),
      'UTC',
    );
    expect(parts.map((part) => [part.id, part.day, part.endedAt - part.startedAt])).toEqual([
      ['app-1', DAY, 30 * MINUTE],
      ['app-1~1', '2026-12-02', 30 * MINUTE],
    ]);
  });
});

describe('buildDailyRollups', () => {
  it('gives nothing for a day without records', () => {
    expect(buildDailyRollups(DAY, none, UTC)).toEqual([]);
  });

  it('rejects a 04:00 bedtime, which would leave no window', () => {
    expect(() => buildDailyRollups(DAY, none, { ...UTC, bedtimeMinute: 4 * 60 })).toThrow(
      RangeError,
    );
  });

  it('splits visit time by scope, mode, category and hour', () => {
    const rollups = buildDailyRollups(
      DAY,
      {
        ...none,
        visits: [
          visit(at('09:30'), 60, 'create', { category: 'work', domain: 'docs.google.com' }),
          visit(at('12:00'), 10, 'scroll', { category: 'social', domain: 'x.com' }),
          visit(at('13:00'), 5, 'deep_read', { domain: 'other.example', day: '2026-12-02' }),
        ],
      },
      UTC,
    );
    expect(rollups.map((rollup) => rollup.scope)).toEqual(['x', 'web']);
    const web = rollups[1];
    expect(web?.attendedMs).toBe(60 * MINUTE);
    expect(web?.msByMode.create).toBe(60 * MINUTE);
    expect(web?.msByCategory).toEqual({ work: 60 * MINUTE });
    expect(web?.msByHour[9]).toBe(30 * MINUTE);
    expect(web?.msByHour[10]).toBe(30 * MINUTE);
    expect(web?.focusBlocks).toEqual([60 * MINUTE]);
    expect(rollups[0]?.switches).toBe(0);
  });

  it('counts only segment time as attended, and switches between modes inside a visit', () => {
    const mixed = visit(at('10:30'), 60, 'learn');
    mixed.segments = [
      { mode: 'learn', startedAt: at('10:40'), endedAt: at('11:00') },
      { mode: 'other', startedAt: at('11:00'), endedAt: at('11:10') },
    ];
    const [web] = buildDailyRollups(DAY, { ...none, visits: [mixed] }, UTC);
    expect(web?.attendedMs).toBe(30 * MINUTE);
    expect(web?.msByHour[10]).toBe(20 * MINUTE);
    expect(web?.msByHour[11]).toBe(10 * MINUTE);
    expect(web?.switches).toBe(1);
  });

  it('counts time between bedtime and the 04:00 rollover', () => {
    const visits = [
      visit(at('22:30'), 60, 'scroll', { domain: 'tiktok.com', category: 'social' }),
      visit(at('03:30', '2026-12-02'), 30, 'scroll', { domain: 'tiktok.com', category: 'social' }),
    ];
    const [tiktok] = buildDailyRollups(DAY, { ...none, visits }, UTC);
    expect(tiktok?.afterBedtimeMs).toBe(60 * MINUTE);
    const [early] = buildDailyRollups(DAY, { ...none, visits }, { ...UTC, bedtimeMinute: 60 });
    expect(early?.afterBedtimeMs).toBe(30 * MINUTE);
  });

  it('counts the repeated hour of a fall-back night once per real minute (New York)', () => {
    // 2026-11-01: 00:30 EDT to 03:30 EST is four real hours, all after a 23:00 bedtime.
    const late = visit(Date.parse('2026-11-01T04:30:00Z'), 240, 'watch', {
      day: '2026-10-31',
      domain: 'youtube.com',
      category: 'video',
    });
    const [youtube] = buildDailyRollups(
      '2026-10-31',
      { ...none, visits: [late] },
      { timeZone: 'America/New_York', bedtimeMinute: 23 * 60 },
    );
    expect(youtube?.afterBedtimeMs).toBe(240 * MINUTE);
    expect(youtube?.msByHour[1]).toBe(120 * MINUTE);
  });

  it('trims desktop time where the browser was attended', () => {
    const browser = visit(at('14:20'), 20, 'learn', {
      category: 'reference',
      domain: 'developer.mozilla.org',
    });
    const rollups = buildDailyRollups(
      DAY,
      { ...none, visits: [desktop(at('14:00'), 60, 'create'), browser] },
      UTC,
    );
    const byScope = Object.fromEntries(rollups.map((rollup) => [rollup.scope, rollup]));
    expect(byScope.desktop?.attendedMs).toBe(40 * MINUTE);
    expect(byScope.web?.attendedMs).toBe(20 * MINUTE);
    expect(byScope.web?.switches).toBe(1);
    expect(byScope.desktop?.switches).toBe(1);
  });

  it('drops a desktop visit the browser covers completely', () => {
    const rollups = buildDailyRollups(
      DAY,
      { ...none, visits: [desktop(at('14:00'), 10, 'create'), visit(at('13:55'), 20, 'learn')] },
      UTC,
    );
    expect(rollups.map((rollup) => rollup.scope)).toEqual(['web']);
  });

  it('makes no focus block from a long video (D39)', () => {
    const film = visit(at('20:00'), 90, 'watch', { domain: 'youtube.com', category: 'video' });
    expect(buildDailyRollups(DAY, { ...none, visits: [film] }, UTC)[0]?.focusBlocks).toEqual([]);
  });

  it('folds impressions and fast passes into feed fields', () => {
    const item = (key: ItemKey, extra: Partial<FeedItem> = {}): FeedItem => ({
      key,
      platform: 'tiktok',
      format: 'short_video',
      source: 'suggested',
      topic: 'comedy',
      author: '@maker',
      firstSeenAt: 0,
      ...extra,
    });
    const impression = (
      id: string,
      itemKey: ItemKey,
      attendedMs: number,
      source: Impression['source'],
      day: DayKey = DAY,
    ): Impression => ({
      id,
      itemKey,
      sessionId: 's1',
      platform: 'tiktok',
      source,
      day,
      startedAt: at('20:00'),
      endedAt: at('20:00') + attendedMs,
      attendedMs,
      expanded: false,
    });
    const items = new Map<ItemKey, FeedItem>([
      ['tiktok:1', item('tiktok:1')],
      ['tiktok:2', item('tiktok:2', { format: 'live', author: undefined })],
    ]);
    const session = (
      id: string,
      attendedMs: number,
      fastPasses: number,
      day: DayKey = DAY,
    ): Session => ({
      id,
      platform: 'tiktok',
      day,
      startedAt: 0,
      endedAt: 100_000,
      attendedMs,
      impressions: 1,
      fastPasses,
    });
    const [tiktok] = buildDailyRollups(
      DAY,
      {
        ...none,
        items,
        sessions: [
          session('s1', 7_000, 2),
          session('s2', 90_000, 0),
          session('s3', 1_000, 5, '2026-12-02'),
        ],
        impressions: [
          impression('a', 'tiktok:1', 2_000, 'suggested'),
          impression('b', 'tiktok:2', 4_000, 'searched'),
          impression('c', 'tiktok:9', 1_500, 'unknown'),
          impression('d', 'tiktok:1', 9_000, 'suggested', '2026-12-02'),
        ],
      },
      UTC,
    );
    expect(tiktok).toMatchObject({
      impressions: 3,
      itemsSeen: 5,
      quickSkips: 4,
      msBySource: { suggested: 2_000, searched: 4_000, unknown: 1_500, followed: 0, sponsored: 0 },
      msByTopic: { comedy: 6_000, unclassified: 1_500 },
      msByFormat: { short_video: 2_000, live: 4_000 },
      creatorMs: { [hashHandle('tiktok', '@maker')]: 2_000 },
      sessionMs: [90_000, 7_000],
      attendedMs: 0,
    });
    expect(tiktok?.dwellHistogram[0]).toBe(2);
    expect(DailyRollupSchema.safeParse(tiktok).success).toBe(true);
  });

  it('counts two tabs reporting the same time once', () => {
    const rollups = buildDailyRollups(
      DAY,
      {
        ...none,
        visits: [
          visit(at('10:00'), 30, 'learn'),
          visit(at('10:15'), 30, 'deep_read', { domain: 'b.example' }),
        ],
      },
      UTC,
    );
    expect(rollups[0]?.attendedMs).toBe(45 * MINUTE);
    expect(rollups[0]?.msByMode).toMatchObject({ learn: 30 * MINUTE, deep_read: 15 * MINUTE });
  });

  it('keeps desktop time in a browser idle gap but does not count it as switches', () => {
    const browser = visit(at('14:00'), 60, 'create', { domain: 'docs.google.com' });
    browser.segments = [
      { mode: 'create', startedAt: at('14:00'), endedAt: at('14:20') },
      { mode: 'create', startedAt: at('14:40'), endedAt: at('15:00') },
    ];
    const rollups = buildDailyRollups(
      DAY,
      { ...none, visits: [browser, desktop(at('14:20'), 20, 'communicate')] },
      UTC,
    );
    const byScope = Object.fromEntries(rollups.map((rollup) => [rollup.scope, rollup]));
    expect(byScope.desktop?.attendedMs).toBe(20 * MINUTE);
    expect(byScope.desktop?.switches).toBe(0);
    expect(byScope.web?.switches).toBe(0);
  });

  it('keeps every invariant for random days of overlapping visits', async () => {
    const segmentArb = fc.record({
      gapSeconds: fc.integer({ min: 0, max: 300 }),
      seconds: fc.integer({ min: 1, max: 40 * 60 }),
      mode: fc.constantFrom(...MODES),
    });
    const visitArb = fc.record({
      offsetMinutes: fc.integer({ min: 0, max: 600 }),
      segments: fc.array(segmentArb, { minLength: 1, maxLength: 6 }),
      domain: fc.constantFrom('example.com', 'docs.google.com', 'tiktok.com', 'youtube.com', null),
    });
    await fc.assert(
      fc.property(
        fc.array(visitArb, { maxLength: 30 }),
        fc.constantFrom('UTC', 'Europe/Paris', 'America/New_York', 'Asia/Kathmandu'),
        fc.oneof(fc.integer({ min: 0, max: 239 }), fc.integer({ min: 18 * 60, max: 1_439 })),
        (steps, timeZone, bedtimeMinute) => {
          const origin = Date.parse('2026-12-01T10:00:00Z');
          const day = dayKey(origin, timeZone);
          // Visits start anywhere in a 10-hour window, so browser and desktop visits overlap freely.
          const visits: Visit[] = steps.map((step, index) => {
            const startedAt = origin + step.offsetMinutes * MINUTE;
            let cursor = startedAt;
            const segments: ModeSegment[] = step.segments.map((segment) => {
              cursor += segment.gapSeconds * 1_000;
              const made = {
                mode: segment.mode,
                startedAt: cursor,
                endedAt: cursor + segment.seconds * 1_000,
              };
              cursor = made.endedAt;
              return made;
            });
            const base = {
              id: `v${index}`,
              category: 'other' as const,
              day,
              startedAt,
              endedAt: cursor,
              segments,
            };
            return step.domain === null
              ? { ...base, source: 'desktop' as const }
              : { ...base, domain: step.domain, source: 'browser' as const };
          });
          const rollups = buildDailyRollups(day, { ...none, visits }, { timeZone, bedtimeMinute });
          let attendedTotal = 0;
          for (const rollup of rollups) {
            expect(DailyRollupSchema.safeParse(rollup).success).toBe(true);
            expect(MODES.reduce((sum, mode) => sum + rollup.msByMode[mode], 0)).toBe(
              rollup.attendedMs,
            );
            expect(rollup.msByHour.reduce((a, b) => a + b, 0)).toBe(rollup.attendedMs);
            expect(Object.values(rollup.msByCategory).reduce((a, b) => a + b, 0)).toBe(
              rollup.attendedMs,
            );
            expect(rollup.afterBedtimeMs).toBeLessThanOrEqual(rollup.attendedMs);
            for (const block of rollup.focusBlocks)
              expect(block).toBeGreaterThanOrEqual(FOCUS_BLOCK_MS);
            attendedTotal += rollup.attendedMs;
          }
          expect(attendedTotal).toBe(unionLength(visits.flatMap((v) => v.segments)));
        },
      ),
      { numRuns: 80 },
    );
  });
});

/** Total length covered by a set of intervals, counting overlaps once. */
function unionLength(intervals: readonly ModeSegment[]): number {
  let total = 0;
  let end = -Infinity;
  for (const { startedAt, endedAt } of [...intervals].sort((a, b) => a.startedAt - b.startedAt)) {
    total += Math.max(0, endedAt - Math.max(startedAt, end));
    end = Math.max(end, endedAt);
  }
  return total;
}
