import { describe, expect, it } from 'vitest';
import { weekDays } from '../compare';
import {
  DailyRollupSchema,
  type DailyRollup,
  FeedItemSchema,
  ImpressionSchema,
  MODES,
  SessionSchema,
  VisitSchema,
} from '../domain';
import { suggestGoal } from '../goals';
import { computeMetrics } from '../metrics/registry';
import { HEADLINE_METRIC_IDS } from '../metrics/types';
import { weekReadout } from '../readout';
import { addDays, dayKey } from '../time';
import { generateSyntheticData, localInstant, seededRandom, syntheticRollups } from './synthetic';

describe('seededRandom', () => {
  it('repeats for a seed and stays in [0, 1)', () => {
    const a = seededRandom(42);
    const b = seededRandom(42);
    const draws = Array.from({ length: 1_000 }, () => a());
    expect(draws).toEqual(Array.from({ length: 1_000 }, () => b()));
    expect(draws.every((draw) => draw >= 0 && draw < 1)).toBe(true);
  });
});

describe('localInstant', () => {
  it('finds the instant for a local wall-clock time, past midnight too', () => {
    expect(localInstant('2026-12-01', 9 * 60, 'Europe/Paris')).toBe(
      Date.parse('2026-12-01T08:00:00Z'),
    );
    expect(localInstant('2026-12-01', 25 * 60, 'Europe/Paris')).toBe(
      Date.parse('2026-12-02T00:00:00Z'),
    );
    expect(localInstant('2026-07-01', 12 * 60, 'America/New_York')).toBe(
      Date.parse('2026-07-01T16:00:00Z'),
    );
  });
});

describe('generateSyntheticData', () => {
  const week = generateSyntheticData({ days: 7 });

  it('is deterministic', () => {
    expect(generateSyntheticData({ days: 7 })).toEqual(week);
    expect(generateSyntheticData({ days: 7, seed: 8 })).not.toEqual(week);
  });

  it('gives records that pass the stored schemas', () => {
    for (const item of week.items) FeedItemSchema.parse(item);
    for (const impression of week.impressions) ImpressionSchema.parse(impression);
    for (const session of week.sessions) SessionSchema.parse(session);
    for (const visit of week.visits) VisitSchema.parse(visit);
    for (const rollup of syntheticRollups(week)) DailyRollupSchema.parse(rollup);
  });

  it('puts every record on its feed day', () => {
    for (const visit of week.visits) expect(visit.day).toBe(dayKey(visit.startedAt, week.timeZone));
    expect(new Set(week.visits.map((visit) => visit.day))).toEqual(new Set(week.days));
  });

  it('keeps rollup invariants', () => {
    for (const rollup of syntheticRollups(week)) {
      expect(MODES.reduce((sum, mode) => sum + rollup.msByMode[mode], 0)).toBe(rollup.attendedMs);
      expect(rollup.msByHour.reduce((a, b) => a + b, 0)).toBe(rollup.attendedMs);
    }
  });
});

describe('synthetic realism', () => {
  it('switches 6 to 12 times an hour on an average work day, and rarely at weekends', () => {
    const data = generateSyntheticData();
    const rollups = syntheticRollups(data);
    const rate = (weekend: boolean) => {
      const days = data.days.filter(
        (day) => [0, 6].includes(new Date(day).getUTCDay()) === weekend,
      );
      return (
        computeMetrics({ rollups: rollups.filter((rollup) => days.includes(rollup.day)) })
          .switches_per_hour ?? 0
      );
    };
    expect(rate(false)).toBeGreaterThanOrEqual(6);
    expect(rate(false)).toBeLessThanOrEqual(12);
    expect(rate(true)).toBeLessThan(5);
  });
});

describe('synthetic month', () => {
  const data = generateSyntheticData();
  const rollups = syntheticRollups(data);
  const on = (days: readonly string[]) => rollups.filter((rollup) => days.includes(rollup.day));
  const firstDay = data.days[0] ?? '2026-11-16';
  const weeks = [0, 1, 2, 3, 4].map((index) => on(weekDays(addDays(firstDay, index * 7))));
  const metrics = (week: readonly DailyRollup[]) => computeMetrics({ rollups: week });
  const isWeekend = (day: string) => [0, 6].includes(new Date(day).getUTCDay());
  const readouts = {
    firstWeek: weekReadout({
      week: weeks[0] ?? [],
      previousWeeks: [],
      today: addDays(firstDay, 7),
    }),
    secondWeek: weekReadout({
      week: weeks[1] ?? [],
      previousWeeks: weeks.slice(0, 1),
      today: addDays(firstDay, 14),
    }),
    lastWeek: weekReadout({
      week: weeks[4] ?? [],
      previousWeeks: weeks.slice(0, 4).reverse(),
      today: addDays(firstDay, 35),
    }),
  };

  it('grows TikTok feed time week by week, as the generator intends', () => {
    const tiktok = weeks.map(
      (week) => metrics(week.filter((rollup) => rollup.scope === 'tiktok')).feed_time ?? 0,
    );
    expect(tiktok[4]).toBeGreaterThan(tiktok[0] ?? 0);
  });

  it('keeps focus blocks and most active time to work days', () => {
    const byKind = (weekend: boolean) =>
      metrics(on(data.days.filter((day) => isWeekend(day) === weekend)));
    expect(byKind(false).active_share).toBeGreaterThan(byKind(true).active_share ?? 1);
    for (const day of data.days.filter((d) => !isWeekend(d)))
      expect(metrics(on([day])).focus_blocks).toBeGreaterThanOrEqual(1);
  });

  it('moves through the readout states as history builds up', () => {
    expect(readouts.firstWeek.state).toBe('first_week');
    expect(readouts.secondWeek.method).toBe('week_over_week');
    expect(readouts.secondWeek.sentence).not.toContain('than usual');
    expect(readouts.lastWeek.method).toBe('robust_z');
  });

  it('leaves the running day out of a partial week', () => {
    const wednesday = addDays(firstDay, 30);
    const soFar = on(weekDays(addDays(firstDay, 28)).filter((day) => day <= wednesday));
    const withToday = weekReadout({
      week: soFar,
      previousWeeks: weeks.slice(0, 4).reverse(),
      today: wednesday,
    });
    const withoutToday = weekReadout({
      week: soFar.filter((rollup) => rollup.day < wednesday),
      previousWeeks: weeks.slice(0, 4).reverse(),
      today: wednesday,
    });
    expect(withToday.movers).toEqual(withoutToday.movers);
  });

  it('matches the golden headline numbers', () => {
    const round = (value: number | null) =>
      value === null ? null : Math.round(value * 1_000) / 1_000;
    const headline = weeks.map((week) => {
      const values = metrics(week);
      return Object.fromEntries(HEADLINE_METRIC_IDS.map((id) => [id, round(values[id])]));
    });
    expect({
      headline,
      sentences: Object.fromEntries(
        Object.entries(readouts).map(([key, readout]) => [key, readout.sentence]),
      ),
      suggestion: suggestGoal(weeks[4] ?? [])?.goal ?? null,
    }).toMatchSnapshot();
  });
});
