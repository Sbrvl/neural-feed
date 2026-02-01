import { describe, expect, it } from 'vitest';
import { type DailyRollup, type Mode, MODES } from './domain';
import { METRIC_IDS } from './metrics/types';
import {
  composeSentence,
  dayReadout,
  daysWithData,
  todayReadout,
  weekReadout,
  type ComparedWith,
  type Direction,
  type Period,
} from './readout';
import { emptyRollup } from './rollup/merge';
import { modes as modeRecord } from './testing/arbitraries';
import { addDays, type DayKey } from './time';

const HOUR = 3_600_000;
const START: DayKey = '2026-11-02';
/** Behaviour only (D31): no judgement and no claim about the mind. */
const BANNED =
  /good|bad|better|worse|health|brain|attention span|addict|too much|great|poor|well done/i;

/** A day with `hours` on screen split over modes, and a TikTok feed with a chosen-for-you share. */
function day(
  offset: number,
  modes: Partial<Record<Mode, number>>,
  chosen = 0.5,
  switches = 10,
): DailyRollup[] {
  const date = addDays(START, offset);
  const msByMode = modeRecord(
    Object.fromEntries(Object.entries(modes).map(([mode, hours]) => [mode, hours * HOUR])),
  );
  const attendedMs = MODES.reduce((sum, mode) => sum + msByMode[mode], 0);
  const feedMs = msByMode.scroll;
  return [
    {
      ...emptyRollup(date, 'web'),
      attendedMs: attendedMs - feedMs,
      msByMode: { ...msByMode, scroll: 0 },
      switches,
    },
    {
      ...emptyRollup(date, 'tiktok'),
      attendedMs: feedMs,
      msByMode: modeRecord({ scroll: feedMs }),
      impressions: 100,
      quickSkips: 40,
      msBySource: {
        followed: feedMs * (1 - chosen),
        suggested: feedMs * chosen,
        sponsored: 0,
        searched: 0,
        unknown: 0,
      },
      msByFormat: { short_video: feedMs },
      sessionMs: [feedMs],
    },
  ];
}

const usual = (offset: number) =>
  day(offset, { create: 2, deep_read: 1, scroll: 1, communicate: 1 });

describe('composeSentence', () => {
  const periods: Period[] = ['that day', 'this week'];
  const baselines: ComparedWith[] = ['usual', 'last week'];
  const directions: Direction[] = ['up', 'down'];

  it('reads well and stays neutral for every combination of one or two movers', () => {
    const sentences = new Set<string>();
    for (const period of periods)
      for (const comparedWith of baselines)
        for (const lead of METRIC_IDS)
          for (const leadDirection of directions)
            for (const second of [null, ...METRIC_IDS])
              for (const secondDirection of directions) {
                if (second === lead) continue;
                const movers = [{ id: lead, direction: leadDirection }];
                if (second !== null) movers.push({ id: second, direction: secondDirection });
                const sentence = composeSentence(movers, { period, comparedWith, details: {} });
                expect(sentence).toMatch(/^[A-Z][^.]*\.$/);
                expect(sentence).toContain(` than ${comparedWith}`);
                expect(sentence).not.toMatch(BANNED);
                expect(sentence).not.toContain('{period}');
                sentences.add(sentence);
              }
    expect(sentences.size).toBeGreaterThan(500);
  });

  it('puts the lead detail after its comparison', () => {
    expect(
      composeSentence(
        [
          { id: 'active_share', direction: 'up' },
          { id: 'switches_per_hour', direction: 'down' },
        ],
        {
          period: 'that day',
          comparedWith: 'usual',
          details: { active_share: ': 3 h of writing and deep reading' },
        },
      ),
    ).toBe(
      'More of that day was active than usual: 3 h of writing and deep reading, and fewer switches.',
    );
  });

  it('needs a mover', () => {
    expect(() =>
      composeSentence([], { period: 'that day', comparedWith: 'usual', details: {} }),
    ).toThrow(RangeError);
  });
});

describe('daysWithData', () => {
  it('counts distinct days with time or impressions', () => {
    expect(
      daysWithData([...usual(0), ...usual(0), ...usual(1), emptyRollup('2026-12-25', 'web')]),
    ).toBe(2);
  });
});

describe('todayReadout', () => {
  it('says when nothing is recorded', () => {
    expect(todayReadout({ today: [], hasHistory: true })).toMatchObject({
      state: 'empty',
      sentence: 'Nothing recorded yet today.',
    });
  });

  it('gives a live summary and no comparison while the day runs', () => {
    expect(todayReadout({ today: usual(10), hasHistory: true })).toEqual({
      state: 'steady',
      sentence:
        'Today so far: 5 h on screen, 60% of it active. It is compared with your usual once the day ends.',
      movers: [],
      method: null,
    });
    expect(todayReadout({ today: usual(10), hasHistory: false }).state).toBe('first_week');
  });

  it('does not call a working morning unusual against whole days (morning bias)', () => {
    // By 11:00 only work has happened; whole earlier days also hold the evening's feeds.
    const morning = day(10, { create: 2, deep_read: 1 });
    const readout = todayReadout({ today: morning, hasHistory: true });
    expect(readout.movers).toEqual([]);
    expect(readout.sentence).not.toMatch(/than usual/);
  });
});

describe('dayReadout', () => {
  const history = Array.from({ length: 10 }, (_, offset) => usual(offset));

  it('says when nothing is recorded', () => {
    expect(dayReadout({ day: [], previousDays: history })).toMatchObject({
      state: 'empty',
      sentence: 'Nothing was recorded that day.',
    });
  });

  it('shows totals in the first week', () => {
    const readout = dayReadout({ day: usual(10), previousDays: history.slice(0, 6) });
    expect(readout).toEqual({
      state: 'first_week',
      sentence:
        'That day: 5 h on screen, 60% of it active. Comparisons start after a week of data.',
      movers: [],
      method: null,
    });
  });

  it('falls back to feed time when only impressions were recorded', () => {
    const [, feed] = usual(10);
    const onlyFeed = feed === undefined ? [] : [{ ...feed, attendedMs: 0, msByMode: modeRecord() }];
    expect(dayReadout({ day: onlyFeed, previousDays: [] }).sentence).toBe(
      'That day: 1 h of feed posts on screen. Comparisons start after a week of data.',
    );
  });

  it('says much like usual when nothing moved', () => {
    const readout = dayReadout({ day: usual(10), previousDays: history });
    expect(readout).toMatchObject({
      state: 'steady',
      method: 'robust_z',
      sentence: 'Much like usual: 5 h on screen, 60% of it active.',
    });
  });

  it('names what moved most, with detail', () => {
    const today = day(10, { create: 3, deep_read: 1, scroll: 1 });
    const readout = dayReadout({ day: today, previousDays: history });
    expect(readout.state).toBe('moved');
    expect(readout.sentence).toBe(
      'More of that day was active than usual: 4 h of writing and deep reading.',
    );
    expect(readout.movers.map((mover) => [mover.id, mover.direction])).toEqual([
      ['active_share', 'up'],
    ]);
  });

  it('names the passive modes when less was active', () => {
    const today = day(10, { create: 1, scroll: 3, watch: 1 });
    expect(dayReadout({ day: today, previousDays: history }).sentence).toMatch(
      /^Less of that day was active than usual: 4 h of scrolling and watching/,
    );
  });

  it('adds the main format when chosen for you leads', () => {
    const today = day(10, { create: 2, deep_read: 1, scroll: 1, communicate: 1 }, 0.95);
    expect(dayReadout({ day: today, previousDays: history }).sentence).toBe(
      'More of your feed time was chosen for you than usual, mostly short video.',
    );
  });

  it('leaves the detail out when no named mode or main format has time', () => {
    const onlyOther = day(10, { other: 4, create: 0.2 });
    expect(dayReadout({ day: onlyOther, previousDays: history }).sentence).toBe(
      'Less of that day was active than usual, and less feed time.',
    );
  });

  it('ignores changes too small to matter', () => {
    const today = day(10, { create: 2, deep_read: 1, scroll: 1, communicate: 1 }, 0.53);
    expect(dayReadout({ day: today, previousDays: history }).state).toBe('steady');
  });
});

describe('weekReadout', () => {
  const week = (first: number, modes: Partial<Record<Mode, number>>, chosen = 0.5) =>
    Array.from({ length: 7 }, (_, offset) => day(first + offset, modes, chosen)).flat();
  const base = { create: 2, deep_read: 1, scroll: 1, communicate: 1 };

  it('says when nothing is recorded', () => {
    expect(weekReadout({ week: [], previousWeeks: [] }).sentence).toBe(
      'Nothing recorded yet this week.',
    );
  });

  it('shows totals with no earlier week', () => {
    expect(weekReadout({ week: week(0, base), previousWeeks: [[]] }).sentence).toBe(
      'This week so far: 35 h on screen, 60% of it active. Comparisons start next week.',
    );
  });

  it('compares with last week before seven days of data exist', () => {
    const lastWeek = Array.from({ length: 3 }, (_, offset) => day(4 + offset, base)).flat();
    const readout = weekReadout({
      week: week(7, { ...base, scroll: 3 }),
      previousWeeks: [lastWeek],
    });
    expect(readout.method).toBe('week_over_week');
    expect(readout.sentence).toBe(
      'More feed time than last week: 3 h a day, and a longer stretch in one feed.',
    );
  });

  it('says much like last week when the change is small', () => {
    const lastWeek = day(6, base);
    expect(weekReadout({ week: week(7, base), previousWeeks: [lastWeek] }).sentence).toBe(
      'Much like last week: 35 h on screen, 60% of it active.',
    );
  });

  it('uses robust z-scores over up to four weeks once seven days exist', () => {
    const previousWeeks = [21, 14, 7, 0, -7].map((first) => week(first, base));
    const readout = weekReadout({ week: week(28, base, 0.9), previousWeeks });
    expect(readout.method).toBe('robust_z');
    expect(readout.sentence).toBe(
      'More of your feed time was chosen for you than usual, mostly short video.',
    );
  });

  it('skips empty weeks in the history', () => {
    const readout = weekReadout({ week: week(28, base), previousWeeks: [[], week(14, base)] });
    expect(readout).toMatchObject({ state: 'steady', method: 'robust_z' });
  });
});
