import { describe, expect, it } from 'vitest';
import { dayStart } from '@neuralfeed/core/time';
import { splitByDay } from './repo';

describe('splitByDay', () => {
  it('cuts segments at each 04:00 rollover and groups them by day', () => {
    const rollover = dayStart('2026-12-19', 'Europe/Paris');
    expect(
      splitByDay(
        [
          { mode: 'other', startedAt: rollover - 2_000, endedAt: rollover - 1_000 },
          { mode: 'scroll', startedAt: rollover - 500, endedAt: rollover + 500 },
          { mode: 'watch', startedAt: rollover + 600, endedAt: rollover + 700 },
        ],
        'Europe/Paris',
      ),
    ).toEqual([
      {
        day: '2026-12-18',
        segments: [
          { mode: 'other', startedAt: rollover - 2_000, endedAt: rollover - 1_000 },
          { mode: 'scroll', startedAt: rollover - 500, endedAt: rollover },
        ],
      },
      {
        day: '2026-12-19',
        segments: [
          { mode: 'scroll', startedAt: rollover, endedAt: rollover + 500 },
          { mode: 'watch', startedAt: rollover + 600, endedAt: rollover + 700 },
        ],
      },
    ]);
  });
});
