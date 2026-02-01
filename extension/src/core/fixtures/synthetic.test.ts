import { describe, expect, it } from 'vitest';
import { weekDays } from '../compare';
import {
  DailyRollupSchema,
  FeedItemSchema,
  ImpressionSchema,
  MODES,
  SessionSchema,
  VisitSchema,
} from '../domain';
import { suggestGoal } from '../goals';
import { computeMetrics } from '../metrics/registry';
import { dayReadout, weekReadout } from '../readout';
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

describe('golden synthetic month', () => {
  const data = generateSyntheticData();
  const rollups = syntheticRollups(data);
  const on = (days: readonly string[]) => rollups.filter((rollup) => days.includes(rollup.day));
  const weeks = [0, 1, 2, 3, 4].map((index) =>
    on(weekDays(addDays(data.days[0] ?? '2026-11-16', index * 7))),
  );
  const lastDay = data.days.at(-1) ?? '2026-12-20';
  const firstDay = data.days[0] ?? '2026-11-16';

  it('matches the golden metrics, readouts and suggestion', () => {
    const golden = {
      counts: {
        items: data.items.length,
        impressions: data.impressions.length,
        sessions: data.sessions.length,
        visits: data.visits.length,
        rollups: rollups.length,
      },
      dailyMetrics: Object.fromEntries(
        data.days.map((day) => [day, computeMetrics({ rollups: on([day]) })]),
      ),
      weekMetrics: weeks.map((week) => computeMetrics({ rollups: week })),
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
      lastDay: dayReadout({
        day: on([lastDay]),
        previousDays: data.days.slice(-29, -1).map((day) => on([day])),
      }),
      suggestion: suggestGoal(weeks[4] ?? []),
      lastDayRollups: on([lastDay]),
    };
    expect(golden).toMatchSnapshot();
  });
});
