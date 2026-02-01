import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { DayKey } from '@neuralfeed/core/time';
import { largestUsage, liveUsage, type AttendedSpan } from './usage';

const PARIS = 'Europe/Paris';
const NOW = Date.parse('2026-12-21T10:00:00+01:00');

beforeEach(() => {
  fakeBrowser.reset();
});

const at = (iso: string) => Date.parse(`${iso}+01:00`);
const span = (domain: string, day: string, from: string, minutes: number): AttendedSpan => ({
  domain,
  day: day as DayKey,
  startedAt: at(from),
  endedAt: at(from) + minutes * 60_000,
  mode: 'scroll',
});

describe('liveUsage', () => {
  it("adds up today's reports per domain and starts again on a new day", async () => {
    await liveUsage.addAttended('b1', [
      span('youtube.com', '2026-12-21', '2026-12-21T09:00:00', 15),
    ]);
    await liveUsage.addAttended('b2', [
      span('youtube.com', '2026-12-21', '2026-12-21T09:20:00', 5),
      span('reddit.com', '2026-12-21', '2026-12-21T09:20:00', 1),
    ]);
    // Late, for the day before: ignored.
    await liveUsage.addAttended('b3', [
      span('youtube.com', '2026-12-20', '2026-12-21T02:00:00', 60),
    ]);
    expect(await liveUsage.attendedMinutesToday('youtube.com', NOW, PARIS)).toBe(20);
    expect(await liveUsage.attendedMinutesToday('x.com', NOW, PARIS)).toBe(0);
    expect(await liveUsage.attendedMinutesToday('youtube.com', NOW + 86_400_000, PARIS)).toBe(0);
    await liveUsage.addAttended('b4', [
      span('youtube.com', '2026-12-22', '2026-12-22T09:00:00', 1),
    ]);
    expect(await liveUsage.attendedMinutesToday('reddit.com', NOW + 86_400_000, PARIS)).toBe(0);
    expect(await liveUsage.attendedMinutesToday('youtube.com', NOW + 86_400_000, PARIS)).toBe(1);
  });

  it('counts a resent batch once', async () => {
    const spans = [span('youtube.com', '2026-12-21', '2026-12-21T09:00:00', 10)];
    await liveUsage.addAttended('b1', spans);
    await liveUsage.addAttended('b1', spans);
    expect(await liveUsage.attendedMinutesToday('youtube.com', NOW, PARIS)).toBe(10);
  });

  it('counts time two tabs on one domain overlap only once', async () => {
    // Tab A 09:00-09:10, tab B 09:05-09:15, then tab A again 09:12-09:14 (inside B).
    await liveUsage.addAttended('a1', [
      span('youtube.com', '2026-12-21', '2026-12-21T09:00:00', 10),
    ]);
    await liveUsage.addAttended('b1', [
      span('youtube.com', '2026-12-21', '2026-12-21T09:05:00', 10),
    ]);
    await liveUsage.addAttended('a2', [
      span('youtube.com', '2026-12-21', '2026-12-21T09:12:00', 2),
    ]);
    expect(await liveUsage.attendedMinutesToday('youtube.com', NOW, PARIS)).toBe(15);
  });
});

describe('largestUsage', () => {
  it('takes the larger reading', async () => {
    const fixed = (n: number) => ({ attendedMinutesToday: () => Promise.resolve(n) });
    expect(await largestUsage(fixed(3), fixed(7)).attendedMinutesToday('a.com', NOW, PARIS)).toBe(
      7,
    );
  });
});
