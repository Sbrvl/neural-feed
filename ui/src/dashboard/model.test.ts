import { generateSyntheticData, syntheticRollups } from '@neuralfeed/core/fixtures/synthetic';
import { describe, expect, it } from 'vitest';
import type { DaySpan } from '../modes';
import {
  coverageOf,
  dayNumber,
  feedRollups,
  isoWeek,
  metrics,
  localTime,
  rangeLabel,
  siteTimes,
  siteTotals,
  sourceShares,
  stretches,
  summarise,
  totals,
  typicalDay,
} from './model';
import { spansFromVisits } from './spans';

const MIN = 60_000;
const span = (start: number, end: number, mode: DaySpan['mode'], site = 'a.com'): DaySpan => ({
  start: start * MIN,
  end: end * MIN,
  mode,
  site,
});

describe('dates', () => {
  it('numbers ISO weeks from the Thursday', () => {
    expect(isoWeek('2026-01-01')).toBe(1);
    expect(isoWeek('2024-12-30')).toBe(1);
    expect(isoWeek('2026-12-14')).toBe(51);
  });
  it('labels a range once per month', () => {
    expect(rangeLabel('2026-12-14', '2026-12-20')).toBe('14 – 20 Dec');
  });
  it('counts install day as day 1', () => {
    expect(dayNumber('2026-12-14', '2026-12-14')).toBe(1);
    expect(dayNumber('2026-12-14', '2026-12-20')).toBe(7);
  });
  it('writes a minute of the day as a clock', () => {
    expect(localTime(23 * 60)).toBe('23:00');
    expect(localTime(24 * 60 + 30)).toBe('00:30');
  });
});

describe('sourceShares', () => {
  it('counts suggested and sponsored as chosen for you', () => {
    expect(
      sourceShares({ followed: 40, searched: 10, suggested: 30, sponsored: 10, unknown: 10 }),
    ).toEqual({
      chosen: 40 / 90,
      sponsored: 10 / 90,
      unknown: 0.1,
    });
  });
  it('agrees with core chosen_for_you on five weeks of feeds', () => {
    const feeds = feedRollups(syntheticRollups(generateSyntheticData()));
    expect(sourceShares(totals(feeds).msBySource).chosen).toBe(metrics(feeds).chosen_for_you);
  });
  it('is zero with no time', () => {
    expect(
      sourceShares({ followed: 0, searched: 0, suggested: 0, sponsored: 0, unknown: 0 }).chosen,
    ).toBe(0);
  });
});

describe('coverageOf', () => {
  it('says whole Mac only when the Mac app recorded a day', () => {
    const rollups = syntheticRollups(generateSyntheticData());
    expect(coverageOf(rollups.filter((r) => r.scope !== 'desktop'))).toBe('browser');
    expect(coverageOf(rollups)).toBe('mac');
  });
});

describe('summarise', () => {
  it('finds focus blocks across short gaps and the longest stretch', () => {
    const s = summarise([
      span(0, 20, 'create'),
      span(20.5, 40, 'create', 'b.com'),
      span(40, 50, 'scroll', 'x.com'),
    ]);
    expect(s.focus).toHaveLength(1);
    expect(s.focusMs).toBe(40 * MIN);
    expect(s.activeShare).toBeCloseTo(39.5 / 49.5);
    expect(s.longest?.mode).toBe('create');
  });
  it('does not count passive time as focus', () => {
    expect(summarise([span(0, 60, 'watch')]).focus).toHaveLength(0);
  });
  it('joins stretches of one mode and keeps their sites', () => {
    const st = stretches([span(0, 10, 'create'), span(10.5, 20, 'create', 'b.com')]);
    expect(st).toHaveLength(1);
    expect(st[0]?.sites).toEqual(['a.com', 'b.com']);
  });
});

describe('siteTimes', () => {
  it('ranks sites by time with their mode mix', () => {
    const rows = siteTimes([
      span(0, 30, 'create'),
      span(30, 40, 'scroll'),
      span(40, 50, 'watch', 'b.com'),
    ]);
    expect(rows.map((r) => r.site)).toEqual(['a.com', 'b.com']);
    expect(rows[0]?.modes.create).toBeCloseTo(0.75);
  });
});

describe('siteTotals', () => {
  it('sums rows per site and keeps the first row’s category and app', () => {
    const rows = siteTotals([
      { site: 'Code', mode: 'create', ms: 30, category: 'work', bundleId: 'com.microsoft.VSCode' },
      { site: 'a.com', mode: 'scroll', ms: 10, category: 'social' },
      { site: 'Code', mode: 'learn', ms: 10, category: 'work', bundleId: 'com.microsoft.VSCode' },
      { site: 'empty.com', mode: 'other', ms: 0 },
    ]);
    expect(rows).toEqual([
      {
        site: 'Code',
        ms: 40,
        category: 'work',
        modes: { create: 0.75, learn: 0.25 },
        bundleId: 'com.microsoft.VSCode',
      },
      { site: 'a.com', ms: 10, category: 'social', modes: { scroll: 1 } },
    ]);
  });
});

describe('typicalDay', () => {
  const day = (offset: number, spans: DaySpan[]) => ({
    start: offset,
    spans: spans.map((s) => ({ ...s, start: s.start + offset, end: s.end + offset })),
  });
  it('needs four earlier days', () => {
    expect(typicalDay([day(0, [span(0, 60, 'create')])], 0, 60 * MIN)).toEqual([]);
  });
  it('takes the mode most days had in each slot', () => {
    const base = 10_000 * MIN;
    const days = [
      day(0, [span(0, 30, 'create')]),
      day(1000 * MIN, [span(0, 30, 'create')]),
      day(2000 * MIN, [span(0, 30, 'scroll')]),
      day(3000 * MIN, []),
    ];
    const ghost = typicalDay(days, base, base + 60 * MIN);
    expect(ghost).toEqual([{ start: base, end: base + 30 * MIN, mode: 'create', site: 'typical' }]);
  });
});

describe('spansFromVisits', () => {
  it('joins segments of one site and mode across short gaps, per day', () => {
    const map = spansFromVisits([
      {
        id: 'v1',
        domain: 'a.com',
        category: 'work',
        day: '2026-12-14',
        startedAt: 0,
        endedAt: 20 * MIN,
        source: 'browser',
        segments: [
          { mode: 'create', startedAt: 0, endedAt: 10 * MIN },
          { mode: 'create', startedAt: 10.5 * MIN, endedAt: 20 * MIN },
        ],
      },
      {
        id: 'v2',
        category: 'communication',
        day: '2026-12-14',
        startedAt: 30 * MIN,
        endedAt: 40 * MIN,
        source: 'desktop',
        segments: [{ mode: 'communicate', startedAt: 30 * MIN, endedAt: 40 * MIN }],
      },
    ]);
    expect(map.get('2026-12-14')).toEqual([
      { start: 0, end: 20 * MIN, mode: 'create', site: 'a.com', category: 'work' },
      {
        start: 30 * MIN,
        end: 40 * MIN,
        mode: 'communicate',
        site: 'communication',
        category: 'communication',
      },
    ]);
  });
});
