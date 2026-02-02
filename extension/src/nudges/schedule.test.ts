import { describe, expect, it } from 'vitest';
import { inQuietHours, nextOccurrence } from './schedule';

const PARIS = 'Europe/Paris';
const at = (iso: string) => Date.parse(iso);

describe('nextOccurrence', () => {
  it('picks the next listed weekday at the local time', () => {
    // Friday 18 December 2026, 15:00 in Paris: weekdays at 14:00 come on Monday.
    expect(nextOccurrence([1, 2, 3, 4, 5], '14:00', at('2026-12-18T15:00:00+01:00'), PARIS)).toBe(
      at('2026-12-21T14:00:00+01:00'),
    );
    expect(nextOccurrence([5], '14:00', at('2026-12-18T13:59:00+01:00'), PARIS)).toBe(
      at('2026-12-18T14:00:00+01:00'),
    );
    // Same weekday, time already passed: a week later.
    expect(nextOccurrence([5], '14:00', at('2026-12-18T14:00:00+01:00'), PARIS)).toBe(
      at('2026-12-25T14:00:00+01:00'),
    );
  });

  it('fires after the jump when a spring-forward gap skips the time', () => {
    // 29 March 2026: Paris goes from 02:00 to 03:00; 02:30 never happens.
    expect(nextOccurrence([0], '02:30', at('2026-03-29T00:00:00+01:00'), PARIS)).toBe(
      at('2026-03-29T03:00:00+02:00'),
    );
  });

  it('fires once in a repeated autumn hour', () => {
    // 25 October 2026: 02:30 happens at +02:00 and again at +01:00.
    const first = nextOccurrence([0], '02:30', at('2026-10-25T00:00:00+02:00'), PARIS);
    expect(first).toBe(at('2026-10-25T02:30:00+02:00'));
    expect(nextOccurrence([0], '02:30', first ?? 0, PARIS)).toBe(at('2026-11-01T02:30:00+01:00'));
  });

  it('keeps local time across a DST change', () => {
    expect(nextOccurrence([1], '09:00', at('2026-03-28T12:00:00+01:00'), PARIS)).toBe(
      at('2026-03-30T09:00:00+02:00'),
    );
  });
});

describe('inQuietHours', () => {
  const now = (time: string) => at(`2026-12-18T${time}:00+01:00`);
  it('is off without quiet hours', () => {
    expect(inQuietHours(null, now('23:00'), PARIS)).toBe(false);
  });
  it('handles windows within a day and across midnight', () => {
    const day = { start: '09:00', end: '12:00' };
    expect(inQuietHours(day, now('09:00'), PARIS)).toBe(true);
    expect(inQuietHours(day, now('12:00'), PARIS)).toBe(false);
    const night = { start: '22:00', end: '07:00' };
    expect(inQuietHours(night, now('23:30'), PARIS)).toBe(true);
    expect(inQuietHours(night, now('06:59'), PARIS)).toBe(true);
    expect(inQuietHours(night, now('07:00'), PARIS)).toBe(false);
    expect(inQuietHours(night, now('15:00'), PARIS)).toBe(false);
  });
});
