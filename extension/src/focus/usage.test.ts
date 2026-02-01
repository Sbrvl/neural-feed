import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { largestUsage, liveUsage } from './usage';

const PARIS = 'Europe/Paris';
const NOW = Date.parse('2026-12-21T10:00:00+01:00');

beforeEach(() => {
  fakeBrowser.reset();
});

describe('liveUsage', () => {
  it("adds up today's reports per domain and starts again on a new day", async () => {
    await liveUsage.addAttendedMs('youtube.com', '2026-12-21', 15 * 60_000);
    await liveUsage.addAttendedMs('youtube.com', '2026-12-21', 5 * 60_000 + 59_000);
    await liveUsage.addAttendedMs('reddit.com', '2026-12-21', 60_000);
    await liveUsage.addAttendedMs('youtube.com', '2026-12-20', 60 * 60_000); // late, ignored
    expect(await liveUsage.attendedMinutesToday('youtube.com', NOW, PARIS)).toBe(20);
    expect(await liveUsage.attendedMinutesToday('x.com', NOW, PARIS)).toBe(0);
    expect(await liveUsage.attendedMinutesToday('youtube.com', NOW + 86_400_000, PARIS)).toBe(0);
    await liveUsage.addAttendedMs('youtube.com', '2026-12-22', 60_000);
    expect(await liveUsage.attendedMinutesToday('reddit.com', NOW + 86_400_000, PARIS)).toBe(0);
    expect(await liveUsage.attendedMinutesToday('youtube.com', NOW + 86_400_000, PARIS)).toBe(1);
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
