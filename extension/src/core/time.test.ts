import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { addDays, dayKey, dayStart, hourOfDay, minuteOfDay, type DayKey } from './time';

const ZONES = [
  'UTC',
  'America/New_York',
  'Europe/London',
  'Europe/Paris',
  'Asia/Kolkata',
  'Australia/Lord_Howe',
  'Pacific/Chatham',
] as const;

const at = (iso: string) => Date.parse(iso);
const HOUR = 3_600_000;
/** Instants from 2000 to 2040. */
const instant = fc.integer({ min: Date.UTC(2000, 0, 1), max: Date.UTC(2040, 0, 1) });
const day = fc
  .date({
    min: new Date(Date.UTC(2000, 0, 1)),
    max: new Date(Date.UTC(2039, 11, 31)),
    noInvalidDate: true,
  })
  .map((date) => date.toISOString().slice(0, 10) as DayKey);

/** The instant the wall clock in `timeZone` reads 04:00 on `day`, found by search. */
function rolloverInstant(target: DayKey, timeZone: string): number {
  const [year, month, date] = target.split('-').map(Number) as [number, number, number];
  const utcFour = Date.UTC(year, month - 1, date, 4);
  for (let offset = -14 * 4; offset <= 14 * 4; offset++) {
    const ts = utcFour + offset * 15 * 60_000;
    if (minuteOfDay(ts, timeZone) === 240 && dayKey(ts, timeZone) === target) return ts;
  }
  throw new Error(`04:00 never happens on ${target} in ${timeZone}`);
}

describe('dayKey', () => {
  it('rolls over at 04:00 local time, not midnight', () => {
    expect(dayKey(at('2026-06-10T23:30:00Z'), 'UTC')).toBe('2026-06-10');
    expect(dayKey(at('2026-06-11T03:59:59.999Z'), 'UTC')).toBe('2026-06-10');
    expect(dayKey(at('2026-06-11T04:00:00Z'), 'UTC')).toBe('2026-06-11');
  });

  it('crosses months and years', () => {
    expect(dayKey(at('2027-01-01T02:00:00Z'), 'UTC')).toBe('2026-12-31');
    expect(dayKey(at('2028-03-01T01:00:00Z'), 'UTC')).toBe('2028-02-29');
  });

  it('uses the local clock when spring-forward skips 02:00 (New York)', () => {
    const zone = 'America/New_York';
    // 2026-03-08 02:00 EST jumps to 03:00 EDT.
    expect(dayKey(at('2026-03-08T06:30:00Z'), zone)).toBe('2026-03-07'); // 01:30 EST
    expect(dayKey(at('2026-03-08T07:59:59Z'), zone)).toBe('2026-03-07'); // 03:59 EDT
    expect(dayKey(at('2026-03-08T08:00:00Z'), zone)).toBe('2026-03-08'); // 04:00 EDT
    // The feed day that holds the change is 23 hours long.
    expect(dayKey(at('2026-03-07T09:00:00Z') - 1, zone)).toBe('2026-03-06');
    expect(dayKey(at('2026-03-07T09:00:00Z'), zone)).toBe('2026-03-07');
  });

  it('keeps both 01:30s in the previous day when fall-back repeats an hour (New York)', () => {
    const zone = 'America/New_York';
    // 2026-11-01 02:00 EDT falls back to 01:00 EST.
    expect(dayKey(at('2026-11-01T05:30:00Z'), zone)).toBe('2026-10-31'); // 01:30 EDT
    expect(dayKey(at('2026-11-01T06:30:00Z'), zone)).toBe('2026-10-31'); // 01:30 EST
    expect(dayKey(at('2026-11-01T08:59:59Z'), zone)).toBe('2026-10-31'); // 03:59 EST
    expect(dayKey(at('2026-11-01T09:00:00Z'), zone)).toBe('2026-11-01'); // 04:00 EST
  });

  it('handles a DST change at 01:00 UTC (London)', () => {
    // 2026-03-29 01:00 GMT jumps to 02:00 BST.
    expect(dayKey(at('2026-03-29T02:59:00Z'), 'Europe/London')).toBe('2026-03-28'); // 03:59 BST
    expect(dayKey(at('2026-03-29T03:00:00Z'), 'Europe/London')).toBe('2026-03-29'); // 04:00 BST
  });

  it('throws on an unknown time zone', () => {
    expect(() => dayKey(0, 'Mars/Olympus_Mons')).toThrow(RangeError);
  });

  it('matches a fixed-offset oracle in UTC and India', async () => {
    await fc.assert(
      fc.property(instant, (ts) => {
        expect(dayKey(ts, 'UTC')).toBe(new Date(ts - 4 * HOUR).toISOString().slice(0, 10));
        expect(dayKey(ts, 'Asia/Kolkata')).toBe(
          new Date(ts + 5.5 * HOUR - 4 * HOUR).toISOString().slice(0, 10),
        );
      }),
    );
  });

  it('never goes backwards as time moves forward', async () => {
    await fc.assert(
      fc.property(instant, fc.nat(3 * 24 * HOUR), fc.constantFrom(...ZONES), (ts, gap, zone) => {
        expect(dayKey(ts, zone) <= dayKey(ts + gap, zone)).toBe(true);
      }),
    );
  });

  it('advances by at most one day within 23 hours, the shortest day', async () => {
    await fc.assert(
      fc.property(instant, fc.nat(23 * HOUR - 1), fc.constantFrom(...ZONES), (ts, gap, zone) => {
        const next = dayKey(ts + gap, zone);
        const today = dayKey(ts, zone);
        expect([today, addDays(today, 1)]).toContain(next);
      }),
    );
  });

  it('starts every day exactly at local 04:00, DST or not', async () => {
    await fc.assert(
      fc.property(day, fc.constantFrom(...ZONES), (target, zone) => {
        const start = rolloverInstant(target, zone);
        expect(dayKey(start, zone)).toBe(target);
        expect(dayKey(start - 1, zone)).toBe(addDays(target, -1));
      }),
      { numRuns: 200 },
    );
  });
});

describe('dayStart', () => {
  it('is local 04:00, also on DST change days', () => {
    expect(dayStart('2026-06-11', 'UTC')).toBe(at('2026-06-11T04:00:00Z'));
    expect(dayStart('2026-03-08', 'America/New_York')).toBe(at('2026-03-08T08:00:00Z'));
    expect(dayStart('2026-11-01', 'America/New_York')).toBe(at('2026-11-01T09:00:00Z'));
    expect(dayStart('2026-06-11', 'Asia/Kolkata')).toBe(at('2026-06-10T22:30:00Z'));
  });

  it('rejects malformed days', () => {
    expect(() => dayStart('2026-6-1', 'UTC')).toThrow(RangeError);
  });

  it('is the first instant of its day in every zone', async () => {
    await fc.assert(
      fc.property(day, fc.constantFrom(...ZONES), (target, zone) => {
        const start = dayStart(target, zone);
        expect(start).toBe(rolloverInstant(target, zone));
        expect(dayKey(start, zone)).toBe(target);
        expect(dayKey(start - 1, zone)).toBe(addDays(target, -1));
      }),
      { numRuns: 100 },
    );
  });
});

describe('hourOfDay and minuteOfDay', () => {
  it('read the local clock', () => {
    const ts = at('2026-07-01T21:45:00Z');
    expect(hourOfDay(ts, 'UTC')).toBe(21);
    expect(hourOfDay(ts, 'Europe/Paris')).toBe(23);
    expect(minuteOfDay(ts, 'Europe/Paris')).toBe(23 * 60 + 45);
    expect(minuteOfDay(ts, 'Asia/Kolkata')).toBe(3 * 60 + 15);
  });

  it('agree with each other and stay in range', async () => {
    await fc.assert(
      fc.property(instant, fc.constantFrom(...ZONES), (ts, zone) => {
        const hour = hourOfDay(ts, zone);
        const minute = minuteOfDay(ts, zone);
        expect(hour).toBeGreaterThanOrEqual(0);
        expect(hour).toBeLessThan(24);
        expect(Math.floor(minute / 60)).toBe(hour);
      }),
    );
  });
});

describe('addDays', () => {
  it('crosses months, leap days and years', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(addDays('2026-06-15', 0)).toBe('2026-06-15');
  });

  it('rejects malformed input', () => {
    expect(() => addDays('2026-6-1', 1)).toThrow(RangeError);
    expect(() => addDays('2026-06-01', 0.5)).toThrow(RangeError);
  });

  it('is undone by the opposite shift and orders days', async () => {
    await fc.assert(
      fc.property(day, fc.integer({ min: -400, max: 400 }), (start, days) => {
        const moved = addDays(start, days);
        expect(addDays(moved, -days)).toBe(start);
        expect(Math.sign(moved.localeCompare(start))).toBe(Math.sign(days));
      }),
    );
  });
});
