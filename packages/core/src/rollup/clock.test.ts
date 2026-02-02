import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { hourOfDay, minuteOfDay } from '../time';
import {
  assertBedtimeMinute,
  BedtimeMinuteSchema,
  EARLIEST_BEDTIME_MINUTE,
  DEFAULT_BEDTIME_MINUTE,
  isAfterBedtime,
  localSlices,
  ROLLOVER_MINUTE,
} from './clock';

const at = (iso: string) => Date.parse(iso);
const MINUTE = 60_000;
const ZONES = ['UTC', 'America/New_York', 'Europe/Paris', 'Asia/Kathmandu', 'Pacific/Chatham'];

describe('localSlices', () => {
  it('cuts at local hours and at the given minutes', () => {
    const slices = localSlices(at('2026-12-01T22:50:00Z'), at('2026-12-01T23:20:00Z'), 'UTC', [
      23 * 60 + 10,
    ]);
    expect(slices.map((slice) => [slice.hour, slice.minute, slice.ms / MINUTE])).toEqual([
      [22, 1370, 10],
      [23, 1380, 10],
      [23, 1390, 5],
      [23, 1395, 5],
    ]);
  });

  it('returns nothing for an empty interval', () => {
    expect(localSlices(10, 10, 'UTC')).toEqual([]);
  });

  it('follows the local clock through a fall-back hour (New York, 2026-11-01)', () => {
    // 01:00 EDT to 01:59 EST: two local hours 1, then hour 2.
    const slices = localSlices(
      at('2026-11-01T05:00:00Z'),
      at('2026-11-01T07:30:00Z'),
      'America/New_York',
    );
    const byHour = new Map<number, number>();
    for (const slice of slices) byHour.set(slice.hour, (byHour.get(slice.hour) ?? 0) + slice.ms);
    expect(byHour.get(1)).toBe(120 * MINUTE);
    expect(byHour.get(2)).toBe(30 * MINUTE);
  });

  it('skips the missing hour of a spring-forward (New York, 2026-03-08)', () => {
    const slices = localSlices(
      at('2026-03-08T06:30:00Z'),
      at('2026-03-08T07:30:00Z'),
      'America/New_York',
    );
    expect(slices.map((slice) => slice.hour)).toEqual([1, 1, 3, 3]);
  });

  it('tiles the interval, and each slice keeps one local hour, in any zone', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: at('2020-01-01T00:00:00Z'), max: at('2035-01-01T00:00:00Z') }),
        fc.integer({ min: 0, max: 6 * 60 * MINUTE }),
        fc.constantFrom(...ZONES),
        fc.integer({ min: 0, max: 1_439 }),
        (start, length, zone, cut) => {
          const slices = localSlices(start, start + length, zone, [cut]);
          expect(slices.reduce((sum, slice) => sum + slice.ms, 0)).toBe(length);
          let expected = start;
          for (const slice of slices) {
            expect(slice.startedAt).toBe(expected);
            expect(slice.ms).toBeGreaterThan(0);
            expect(hourOfDay(slice.startedAt + slice.ms - 1, zone)).toBe(slice.hour);
            const crossesCut =
              minuteOfDay(slice.startedAt, zone) < cut &&
              minuteOfDay(slice.startedAt + slice.ms - 1, zone) >= cut;
            expect(crossesCut).toBe(false);
            expected += slice.ms;
          }
        },
      ),
    );
  });
});

describe('isAfterBedtime', () => {
  it('runs from an evening bedtime across midnight to 04:00', () => {
    expect(isAfterBedtime(22 * 60 + 59, DEFAULT_BEDTIME_MINUTE)).toBe(false);
    expect(isAfterBedtime(23 * 60, DEFAULT_BEDTIME_MINUTE)).toBe(true);
    expect(isAfterBedtime(2 * 60, DEFAULT_BEDTIME_MINUTE)).toBe(true);
    expect(isAfterBedtime(ROLLOVER_MINUTE, DEFAULT_BEDTIME_MINUTE)).toBe(false);
    expect(isAfterBedtime(12 * 60, DEFAULT_BEDTIME_MINUTE)).toBe(false);
  });

  it('runs from a bedtime after midnight to 04:00', () => {
    expect(isAfterBedtime(23 * 60, 60)).toBe(false);
    expect(isAfterBedtime(59, 60)).toBe(false);
    expect(isAfterBedtime(60, 60)).toBe(true);
    expect(isAfterBedtime(ROLLOVER_MINUTE - 1, 60)).toBe(true);
    expect(isAfterBedtime(ROLLOVER_MINUTE, 60)).toBe(false);
  });
});

describe('bedtimes', () => {
  it('accept 18:00 to 03:59 and refuse 04:00 to 17:59', () => {
    for (const ok of [EARLIEST_BEDTIME_MINUTE, 23 * 60, 1_439, 0, ROLLOVER_MINUTE - 1]) {
      expect(BedtimeMinuteSchema.safeParse(ok).success).toBe(true);
      expect(() => {
        assertBedtimeMinute(ok);
      }).not.toThrow();
    }
    for (const bad of [ROLLOVER_MINUTE, 12 * 60, EARLIEST_BEDTIME_MINUTE - 1, -1, 1_440, 1.5]) {
      expect(BedtimeMinuteSchema.safeParse(bad).success).toBe(false);
      expect(() => {
        assertBedtimeMinute(bad);
      }).toThrow(RangeError);
    }
  });
});
