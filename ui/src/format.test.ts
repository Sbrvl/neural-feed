import { describe, expect, it } from 'vitest';
import {
  clock,
  duration,
  durationDelta,
  durationSpoken,
  hourLabel,
  share,
  shareDelta,
} from './format';

const min = 60_000;

describe('format', () => {
  it('reuses the core labels', () => {
    expect(duration(412 * min)).toBe('6 h 52 min');
    expect(share(0.613)).toBe('61%');
  });

  it('speaks durations in words', () => {
    expect(durationSpoken(412 * min)).toBe('6 hours 52 minutes');
    expect(durationSpoken(60 * min)).toBe('1 hour');
    expect(durationSpoken(61 * min)).toBe('1 hour 1 minute');
    expect(durationSpoken(5 * min)).toBe('5 minutes');
  });

  it('describes a change in time without a verdict', () => {
    expect(durationDelta(100 * min, 61 * min)).toEqual({
      direction: 'up',
      amount: '39 min',
      spoken: '39 minutes more than the week before',
    });
    expect(durationDelta(61 * min, 100 * min, 'yesterday').spoken).toBe(
      '39 minutes less than yesterday',
    );
    expect(durationDelta(60 * min, 60 * min + 20_000).direction).toBe('flat');
  });

  it('describes a change in share in points', () => {
    expect(shareDelta(0.47, 0.4)).toEqual({
      direction: 'up',
      amount: '7 pts',
      spoken: '7 percentage points higher than the week before',
    });
    expect(shareDelta(0.39, 0.4).amount).toBe('1 pt');
    expect(shareDelta(0.39, 0.4).spoken).toBe('1 percentage point lower than the week before');
    expect(shareDelta(0.401, 0.399)).toMatchObject({ direction: 'flat', amount: 'same' });
  });

  it('reads feed-day minutes as clock times from 04:00', () => {
    expect(clock(0)).toBe('04:00');
    expect(clock(1181)).toBe('23:41');
    expect(clock(1260)).toBe('01:00');
    expect(hourLabel(4)).toBe('08:00');
    expect(hourLabel(23)).toBe('03:00');
  });
});
