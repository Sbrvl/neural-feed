import { describe, expect, it } from 'vitest';
import type { DayKey } from '@neuralfeed/core/time';
import { both, chosenWeek, countDelta, dash } from './week-data';

const TODAY = '2026-12-17' as DayKey;

describe('week helpers', () => {
  it('reads the week from the route, falling back to this week', () => {
    expect(chosenWeek(null, TODAY)).toBe('2026-12-14');
    expect(chosenWeek('next week', TODAY)).toBe('2026-12-14');
    expect(chosenWeek('2026-12-09', TODAY)).toBe('2026-12-07');
    expect(chosenWeek('2027-01-06', TODAY)).toBe('2026-12-14');
  });

  it('says a count went up, down or stayed', () => {
    expect(countDelta(3, 3, 'block', 'blocks').amount).toBe('same');
    expect(countDelta(4, 3, 'block', 'blocks')).toMatchObject({
      direction: 'up',
      amount: '1 block',
      spoken: '1 block more than the week before',
    });
    expect(countDelta(1, 4, 'block', 'blocks')).toMatchObject({
      direction: 'down',
      amount: '3 blocks',
    });
  });

  it('shows a dash for a missing number and compares only two numbers', () => {
    expect(dash(null, String)).toBe('–');
    expect(dash(0, String)).toBe('0');
    expect(both(null, 1, (a, b) => a - b)).toBeUndefined();
    expect(both(1, null, (a, b) => a - b)).toBeUndefined();
    expect(both(3, 1, (a, b) => a - b)).toBe(2);
  });
});
