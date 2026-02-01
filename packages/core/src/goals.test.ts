import { describe, expect, it } from 'vitest';
import { type DailyRollup, type Scope } from './domain';
import {
  evaluateGoal,
  goalCrossings,
  MIN_SHARE_GOAL_MS,
  suggestGoal,
  type Goal,
  type GoalProgress,
} from './goals';
import { GoalSchema } from './goal-schema';
import { emptyRollup } from './rollup/merge';
import { modes as modeRecord } from './testing/arbitraries';
import { addDays, type DayKey } from './time';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const rollup = (
  scope: Scope,
  fields: Partial<DailyRollup>,
  day: DayKey = '2026-12-01',
): DailyRollup => ({
  ...emptyRollup(day, scope),
  ...fields,
});

const today = [
  rollup('web', {
    attendedMs: 2 * HOUR,
    msByMode: modeRecord({ create: HOUR, communicate: HOUR }),
    msByCategory: { work: HOUR, communication: HOUR },
  }),
  rollup('tiktok', {
    attendedMs: HOUR,
    msByMode: modeRecord({ scroll: HOUR }),
    msByCategory: { social: HOUR },
    msBySource: {
      followed: 20 * MINUTE,
      suggested: 30 * MINUTE,
      sponsored: 10 * MINUTE,
      searched: 0,
      unknown: 5 * MINUTE,
    },
    afterBedtimeMs: 10 * MINUTE,
  }),
];

describe('GoalSchema', () => {
  it('accepts each kind and rejects bad limits', () => {
    const goals: Goal[] = [
      {
        kind: 'budget',
        id: 'a',
        target: { type: 'platform', platform: 'tiktok' },
        maxMsPerDay: 30 * MINUTE,
      },
      {
        kind: 'budget',
        id: 'b',
        target: { type: 'category', category: 'social' },
        maxMsPerDay: HOUR,
      },
      { kind: 'chosen_for_you_cap', id: 'c', maxShare: 0.5 },
      { kind: 'scroll_share_cap', id: 'd', maxShare: 0.2 },
      { kind: 'active_share_min', id: 'e', minShare: 0.4 },
      { kind: 'bedtime', id: 'f', allowanceMs: 0 },
    ];
    for (const goal of goals) expect(GoalSchema.parse(goal)).toEqual(goal);
    expect(
      GoalSchema.safeParse({ kind: 'chosen_for_you_cap', id: 'x', maxShare: 1.2 }).success,
    ).toBe(false);
    expect(
      GoalSchema.safeParse({
        kind: 'budget',
        id: 'x',
        target: { type: 'platform', platform: 'tiktok' },
        maxMsPerDay: 0,
      }).success,
    ).toBe(false);
  });
});

describe('evaluateGoal', () => {
  it('measures platform and category budgets', () => {
    expect(
      evaluateGoal(
        {
          kind: 'budget',
          id: 'p',
          target: { type: 'platform', platform: 'tiktok' },
          maxMsPerDay: 30 * MINUTE,
        },
        today,
      ),
    ).toEqual({
      goalId: 'p',
      kind: 'budget',
      value: HOUR,
      target: 30 * MINUTE,
      fraction: 2,
      status: 'over',
    });
    expect(
      evaluateGoal(
        {
          kind: 'budget',
          id: 'c',
          target: { type: 'category', category: 'work' },
          maxMsPerDay: 2 * HOUR,
        },
        today,
      ),
    ).toMatchObject({ value: HOUR, fraction: 0.5, status: 'within' });
    expect(
      evaluateGoal(
        {
          kind: 'budget',
          id: 'n',
          target: { type: 'category', category: 'news' },
          maxMsPerDay: HOUR,
        },
        today,
      ),
    ).toMatchObject({ value: 0, status: 'within' });
  });

  it('measures composition caps and minimums, leaving unknown sources out', () => {
    expect(
      evaluateGoal({ kind: 'chosen_for_you_cap', id: 'c', maxShare: 0.6 }, today),
    ).toMatchObject({ value: 40 / 60, status: 'over' });
    expect(evaluateGoal({ kind: 'scroll_share_cap', id: 's', maxShare: 0.5 }, today)).toMatchObject(
      { value: 1 / 3, status: 'within' },
    );
    expect(evaluateGoal({ kind: 'active_share_min', id: 'a', minShare: 0.3 }, today)).toMatchObject(
      { value: 1 / 3, status: 'reached' },
    );
    expect(evaluateGoal({ kind: 'active_share_min', id: 'a', minShare: 0.5 }, today)).toMatchObject(
      { status: 'below' },
    );
  });

  it('waits for enough time before judging a share', () => {
    const little = [
      rollup('web', {
        attendedMs: MIN_SHARE_GOAL_MS - 1,
        msByMode: modeRecord({ scroll: MIN_SHARE_GOAL_MS - 1 }),
      }),
    ];
    for (const goal of [
      { kind: 'chosen_for_you_cap', id: 'c', maxShare: 0.5 },
      { kind: 'scroll_share_cap', id: 's', maxShare: 0.5 },
      { kind: 'active_share_min', id: 'a', minShare: 0.5 },
    ] as const)
      expect(evaluateGoal(goal, little)).toMatchObject({
        value: null,
        fraction: null,
        status: 'no_data',
      });
  });

  it('measures feed time after bedtime against the allowance', () => {
    expect(evaluateGoal({ kind: 'bedtime', id: 'b', allowanceMs: 0 }, today)).toMatchObject({
      value: 10 * MINUTE,
      fraction: 1,
      status: 'over',
    });
    expect(evaluateGoal({ kind: 'bedtime', id: 'b', allowanceMs: 0 }, [])).toMatchObject({
      value: 0,
      fraction: 0,
      status: 'within',
    });
    expect(
      evaluateGoal({ kind: 'bedtime', id: 'b', allowanceMs: 20 * MINUTE }, today),
    ).toMatchObject({ fraction: 0.5, status: 'within' });
  });
});

describe('goalCrossings', () => {
  const progress = (
    goalId: string,
    status: GoalProgress['status'],
    value: number | null = 1,
  ): GoalProgress => ({ goalId, kind: 'budget', value, target: 1, fraction: value, status });

  it('announces goals that are over or met, and nothing else', () => {
    expect(
      goalCrossings(
        [
          progress('a', 'over', 2),
          progress('b', 'reached', 0.5),
          progress('c', 'within'),
          progress('d', 'below'),
          progress('e', 'no_data', null),
        ],
        [],
      ),
    ).toEqual({
      crossings: [
        { goalId: 'a', kind: 'exceeded', value: 2 },
        { goalId: 'b', kind: 'met', value: 0.5 },
      ],
      emitted: ['a:exceeded', 'b:met'],
    });
  });

  it('announces each crossing once a day while progress hovers around the line', () => {
    let emitted: string[] = [];
    const announced: string[] = [];
    for (const status of ['within', 'over', 'within', 'over', 'over', 'within', 'over'] as const) {
      const result = goalCrossings([progress('a', status)], emitted);
      emitted = result.emitted;
      announced.push(...result.crossings.map((crossing) => crossing.kind));
    }
    expect(announced).toEqual(['exceeded']);
    expect(goalCrossings([progress('a', 'over')], []).crossings).toHaveLength(1);
  });

  it('keeps an exceeded and a met apart for the same goal', () => {
    const first = goalCrossings([progress('a', 'over')], []);
    const second = goalCrossings([progress('a', 'reached')], first.emitted);
    expect(second.crossings).toEqual([{ goalId: 'a', kind: 'met', value: 1 }]);
    expect(second.emitted).toEqual(['a:exceeded', 'a:met']);
  });
});

describe('suggestGoal', () => {
  const week = (fields: (day: number) => DailyRollup[], days = 7) =>
    Array.from({ length: days }, (_, offset) => fields(offset)).flat();
  const at = (offset: number) => addDays('2026-11-30', offset);

  it('needs a few days of data', () => {
    expect(suggestGoal(week((d) => [rollup('web', { attendedMs: HOUR }, at(d))], 2))).toBeNull();
  });

  it('suggests a chosen-for-you cap first', () => {
    const feed = (d: number) => [
      rollup(
        'tiktok',
        {
          attendedMs: HOUR,
          msBySource: {
            followed: 10 * MINUTE,
            suggested: 50 * MINUTE,
            sponsored: 0,
            searched: 0,
            unknown: 0,
          },
        },
        at(d),
      ),
    ];
    expect(suggestGoal(week(feed))).toEqual({
      goal: { kind: 'chosen_for_you_cap', id: 'suggested-chosen-for-you', maxShare: 0.75 },
      reason: 'Last week 83% of your feed time was chosen for you.',
    });
  });

  it.each([
    [0.6, 0.55],
    [0.65, 0.6],
  ])('caps chosen for you at %f one step lower, at %f', (share, cap) => {
    const feed = (d: number) => [
      rollup(
        'tiktok',
        {
          attendedMs: HOUR,
          msBySource: {
            followed: (1 - share) * HOUR,
            suggested: share * HOUR,
            sponsored: 0,
            searched: 0,
            unknown: 0,
          },
        },
        at(d),
      ),
    ];
    expect(suggestGoal(week(feed))?.goal).toMatchObject({
      kind: 'chosen_for_you_cap',
      maxShare: cap,
    });
  });

  it('then a bedtime allowance', () => {
    const late = (d: number) => [
      rollup('x', { attendedMs: HOUR, afterBedtimeMs: 40 * MINUTE }, at(d)),
    ];
    expect(suggestGoal(week(late))).toEqual({
      goal: { kind: 'bedtime', id: 'suggested-bedtime', allowanceMs: 20 * MINUTE },
      reason: 'Last week you spent about 40 min a day in feeds after bedtime.',
    });
  });

  it('then a budget for the busiest platform', () => {
    const youtube = (d: number) => [
      rollup('youtube', { attendedMs: 100 * MINUTE }, at(d)),
      rollup('reddit', { attendedMs: HOUR }, at(d)),
    ];
    expect(suggestGoal(week(youtube))).toEqual({
      goal: {
        kind: 'budget',
        id: 'suggested-budget-youtube',
        target: { type: 'platform', platform: 'youtube' },
        maxMsPerDay: 75 * MINUTE,
      },
      reason: 'Last week you spent about 1 h 40 min a day on YouTube.',
    });
  });

  it('then a minimum active share', () => {
    const passive = (d: number) => [
      rollup(
        'web',
        { attendedMs: 2 * HOUR, msByMode: modeRecord({ create: 24 * MINUTE, watch: 96 * MINUTE }) },
        at(d),
      ),
    ];
    expect(suggestGoal(week(passive))).toEqual({
      goal: { kind: 'active_share_min', id: 'suggested-active-share', minShare: 0.25 },
      reason: 'Last week 20% of your time on screen was active.',
    });
  });

  it('suggests nothing for a balanced week', () => {
    const balanced = (d: number) => [
      rollup(
        'web',
        { attendedMs: 2 * HOUR, msByMode: modeRecord({ create: HOUR, watch: HOUR }) },
        at(d),
      ),
    ];
    expect(suggestGoal(week(balanced))).toBeNull();
  });
});
