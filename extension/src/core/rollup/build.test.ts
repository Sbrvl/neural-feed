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
  type Session,
  type Visit,
} from '../domain';
import { dayKey, type DayKey } from '../time';
import {
  buildDailyRollups,
  DESKTOP_MODE_BY_CATEGORY,
  modeRecord,
  scopeForDomain,
  visitFromAppEvent,
  type DayRecords,
  type RollupSettings,
} from './build';
import { DEFAULT_BEDTIME_MINUTE } from './clock';

const MINUTE = 60_000;
const DAY: DayKey = '2026-12-01';
const UTC: RollupSettings = { timeZone: 'UTC', bedtimeMinute: DEFAULT_BEDTIME_MINUTE };
const at = (time: string, day: string = DAY) => Date.parse(`${day}T${time}:00Z`);

let ids = 0;
function visit(start: number, minutes: number, mode: Mode, extra: Partial<Visit> = {}): Visit {
  const endedAt = start + minutes * MINUTE;
  return {
    id: `v${ids++}`,
    domain: 'example.com',
    category: 'other',
    day: DAY,
    startedAt: start,
    endedAt,
    msByMode: modeRecord({ [mode]: endedAt - start }),
    source: 'browser',
    ...extra,
  };
}

const none: DayRecords = { impressions: [], items: new Map(), sessions: [], visits: [] };

describe('scopeForDomain', () => {
  it('maps feed domains to their platform and the rest to web', () => {
    expect(scopeForDomain('youtube.com')).toBe('youtube');
    expect(scopeForDomain('twitter.com')).toBe('x');
    expect(scopeForDomain('linkedin.com')).toBe('linkedin');
    expect(scopeForDomain('example.co.uk')).toBe('web');
  });
});

describe('visitFromAppEvent', () => {
  it('gives the whole interval to the category mode, on the feed day it started', () => {
    const made = visitFromAppEvent(
      {
        type: 'app',
        appCategory: 'work',
        startedAt: at('03:30', '2026-12-02'),
        endedAt: at('03:45', '2026-12-02'),
      },
      'd1',
      'UTC',
    );
    expect(made).toMatchObject({ day: DAY, source: 'desktop', category: 'work' });
    expect(made.msByMode.create).toBe(15 * MINUTE);
    expect(VisitSchema.safeParse(made).success).toBe(true);
  });

  it('has a mode for every category', () => {
    expect(Object.values(DESKTOP_MODE_BY_CATEGORY).every((mode) => MODES.includes(mode))).toBe(
      true,
    );
  });
});

describe('buildDailyRollups', () => {
  it('gives nothing for a day without records', () => {
    expect(buildDailyRollups(DAY, none, UTC)).toEqual([]);
  });

  it('rejects a bedtime outside the day', () => {
    expect(() => buildDailyRollups(DAY, none, { ...UTC, bedtimeMinute: 1_440 })).toThrow(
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

  it('spreads attended time over the wall interval when it is less', () => {
    const half = visit(at('10:30'), 60, 'learn');
    half.msByMode = modeRecord({ learn: 20 * MINUTE, other: 10 * MINUTE });
    const [web] = buildDailyRollups(DAY, { ...none, visits: [half] }, UTC);
    expect(web?.attendedMs).toBe(30 * MINUTE);
    expect(web?.msByHour[10]).toBe(15 * MINUTE);
    expect(web?.msByHour[11]).toBe(15 * MINUTE);
  });

  it('counts time between bedtime and the 04:00 rollover', () => {
    const visits = [
      visit(at('22:30'), 60, 'scroll', { domain: 'tiktok.com', category: 'social' }),
      visit(at('03:30', '2026-12-02'), 60, 'scroll', { domain: 'tiktok.com', category: 'social' }),
    ];
    const [tiktok] = buildDailyRollups(DAY, { ...none, visits }, UTC);
    expect(tiktok?.afterBedtimeMs).toBe(60 * MINUTE);
    const [early] = buildDailyRollups(DAY, { ...none, visits }, { ...UTC, bedtimeMinute: 60 });
    expect(early?.afterBedtimeMs).toBe(30 * MINUTE);
  });

  it('counts the repeated hour of a fall-back night once per real minute (New York)', () => {
    const zone = 'America/New_York';
    // 2026-11-01: 00:30 EDT to 03:30 EST is four real hours, all after a 23:00 bedtime.
    const start = Date.parse('2026-11-01T04:30:00Z');
    const late = visit(start, 240, 'watch', {
      day: '2026-10-31',
      domain: 'youtube.com',
      category: 'video',
    });
    const [youtube] = buildDailyRollups(
      '2026-10-31',
      { ...none, visits: [late] },
      { timeZone: zone, bedtimeMinute: 23 * 60 },
    );
    expect(youtube?.afterBedtimeMs).toBe(240 * MINUTE);
    expect(youtube?.msByHour[1]).toBe(120 * MINUTE);
  });

  it('trims desktop time where the browser was in use', () => {
    const app = { ...visit(at('14:00'), 60, 'create', { category: 'work', source: 'desktop' }) };
    delete app.domain;
    const browser = visit(at('14:20'), 20, 'learn', {
      category: 'reference',
      domain: 'developer.mozilla.org',
    });
    const rollups = buildDailyRollups(DAY, { ...none, visits: [app, browser] }, UTC);
    const byScope = Object.fromEntries(rollups.map((rollup) => [rollup.scope, rollup]));
    expect(byScope.desktop?.attendedMs).toBe(40 * MINUTE);
    expect(byScope.web?.attendedMs).toBe(20 * MINUTE);
    expect(byScope.web?.switches).toBe(1);
    expect(byScope.desktop?.switches).toBe(1);
  });

  it('drops a desktop visit the browser covers completely', () => {
    const app = { ...visit(at('14:00'), 10, 'create', { category: 'work', source: 'desktop' }) };
    delete app.domain;
    const browser = visit(at('13:55'), 20, 'learn');
    const rollups = buildDailyRollups(DAY, { ...none, visits: [app, browser] }, UTC);
    expect(rollups.map((rollup) => rollup.scope)).toEqual(['web']);
  });

  it('folds impressions into feed fields', () => {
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
      day: DayKey = DAY,
    ): Impression => ({
      id,
      itemKey,
      sessionId: 's1',
      platform: 'tiktok',
      day,
      startedAt: at('20:00'),
      endedAt: at('20:00') + attendedMs,
      attendedMs,
      expanded: false,
    });
    const items = new Map<ItemKey, FeedItem>([
      ['tiktok:1', item('tiktok:1')],
      ['tiktok:2', item('tiktok:2', { source: 'followed', format: 'live', author: undefined })],
    ]);
    const sessions: Session[] = [
      {
        id: 's1',
        platform: 'tiktok',
        day: DAY,
        startedAt: 0,
        endedAt: 9_000,
        attendedMs: 7_000,
        impressions: 2,
      },
      {
        id: 's2',
        platform: 'tiktok',
        day: DAY,
        startedAt: 0,
        endedAt: 99_000,
        attendedMs: 90_000,
        impressions: 9,
      },
      {
        id: 's3',
        platform: 'tiktok',
        day: '2026-12-02',
        startedAt: 0,
        endedAt: 9_000,
        attendedMs: 1_000,
        impressions: 1,
      },
    ];
    const [tiktok] = buildDailyRollups(
      DAY,
      {
        ...none,
        items,
        sessions,
        impressions: [
          impression('a', 'tiktok:1', 2_000),
          impression('b', 'tiktok:2', 4_000),
          impression('c', 'tiktok:9', 1_500),
          impression('d', 'tiktok:1', 9_000, '2026-12-02'),
        ],
      },
      UTC,
    );
    expect(tiktok).toMatchObject({
      impressions: 3,
      quickSkips: 2,
      msBySource: { suggested: 2_000, followed: 4_000, unknown: 1_500, sponsored: 0, searched: 0 },
      msByTopic: { comedy: 6_000, unclassified: 1_500 },
      msByFormat: { short_video: 2_000, live: 4_000 },
      creatorMs: { [hashHandle('tiktok', '@maker')]: 2_000 },
      sessionMs: [90_000, 7_000],
      attendedMs: 0,
    });
    expect(tiktok?.dwellHistogram.reduce((a, b) => a + b, 0)).toBe(3);
  });

  it('keeps every invariant for random days of visits', async () => {
    const modeMs = fc
      .tuple(...MODES.map(() => fc.integer({ min: 0, max: 3 })))
      .map((weights) => weights);
    const stepArb = fc.record({
      gapSeconds: fc.integer({ min: 0, max: 600 }),
      minutes: fc.integer({ min: 1, max: 90 }),
      weights: modeMs,
      attendedShare: fc.double({ min: 0, max: 1, noNaN: true }),
      domain: fc.constantFrom('example.com', 'docs.google.com', 'tiktok.com', 'youtube.com', null),
    });
    await fc.assert(
      fc.property(
        fc.array(stepArb, { maxLength: 40 }),
        fc.constantFrom('UTC', 'Europe/Paris', 'America/New_York', 'Asia/Kathmandu'),
        fc.integer({ min: 0, max: 1_439 }),
        (steps, timeZone, bedtimeMinute) => {
          let cursor = Date.parse('2026-12-01T10:00:00Z');
          const visits: Visit[] = [];
          const day = dayKey(cursor, timeZone);
          for (const step of steps) {
            const startedAt = cursor + step.gapSeconds * 1_000;
            const endedAt = startedAt + step.minutes * MINUTE;
            const attended = Math.floor((endedAt - startedAt) * step.attendedShare);
            const total = step.weights.reduce((a, b) => a + b, 0) || 1;
            const msByMode = modeRecord(
              Object.fromEntries(
                MODES.map((mode, index) => [
                  mode,
                  Math.floor((attended * (step.weights[index] ?? 0)) / total),
                ]),
              ),
            );
            const made: Visit =
              step.domain === null
                ? {
                    id: `d${visits.length}`,
                    category: 'work',
                    day,
                    startedAt: startedAt - 10 * MINUTE,
                    endedAt,
                    msByMode,
                    source: 'desktop',
                  }
                : {
                    id: `v${visits.length}`,
                    domain: step.domain,
                    category: 'other',
                    day,
                    startedAt,
                    endedAt,
                    msByMode,
                    source: 'browser',
                  };
            visits.push(made);
            if (step.domain !== null) cursor = endedAt;
          }
          const rollups = buildDailyRollups(day, { ...none, visits }, { timeZone, bedtimeMinute });
          let attendedTotal = 0;
          for (const rollup of rollups) {
            expect(DailyRollupSchema.safeParse(rollup).success).toBe(true);
            const byMode = MODES.reduce((sum, mode) => sum + rollup.msByMode[mode], 0);
            expect(byMode).toBe(rollup.attendedMs);
            expect(rollup.msByHour.reduce((a, b) => a + b, 0)).toBe(rollup.attendedMs);
            expect(Object.values(rollup.msByCategory).reduce((a, b) => a + b, 0)).toBe(
              rollup.attendedMs,
            );
            expect(rollup.afterBedtimeMs).toBeLessThanOrEqual(rollup.attendedMs);
            for (const block of rollup.focusBlocks)
              expect(block).toBeGreaterThanOrEqual(FOCUS_BLOCK_MS);
            attendedTotal += rollup.attendedMs;
          }
          const span =
            visits.length === 0
              ? 0
              : Math.max(...visits.map((v) => v.endedAt)) -
                Math.min(...visits.map((v) => v.startedAt));
          expect(attendedTotal).toBeLessThanOrEqual(span);
        },
      ),
      { numRuns: 60 },
    );
  });
});
