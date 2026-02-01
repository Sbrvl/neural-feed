import { storage } from '@wxt-dev/storage';
import { dayKey, type DayKey } from '../core/time';
import type { Database } from '../storage/db';

/** Today's attended minutes on a registrable domain, for daily limits. */
export interface UsageProvider {
  attendedMinutesToday(domain: string, now: number, timeZone: string): Promise<number>;
}

/**
 * Where tracking reports attended time as it arrives, before visits are stored: ingest calls it
 * for each batch with the attended milliseconds per registrable domain and feed day.
 */
export interface AttendedTimeSink {
  addAttendedMs(domain: string, day: DayKey, ms: number): Promise<void>;
}

/** Live totals for the current feed day only: `{ day, ms: { [domain]: milliseconds } }`. */
const liveItem = storage.defineItem<{ day: string; ms: Record<string, number> }>(
  'session:focusAttended',
  { fallback: { day: '', ms: {} } },
);

/** Attended time kept in session storage, so it survives service worker restarts. */
export const liveUsage: AttendedTimeSink & UsageProvider = {
  async addAttendedMs(domain, day, ms) {
    if (!(ms > 0)) return;
    const live = await liveItem.getValue();
    // A new day starts from zero; an older day's report is too late to matter for a limit.
    if (day < live.day) return;
    const totals = day === live.day ? live.ms : {};
    await liveItem.setValue({ day, ms: { ...totals, [domain]: (totals[domain] ?? 0) + ms } });
  },
  async attendedMinutesToday(domain, now, timeZone) {
    const live = await liveItem.getValue();
    const ms = live.day === dayKey(now, timeZone) ? (live.ms[domain] ?? 0) : 0;
    return Math.floor(ms / 60_000);
  },
};

/** Reads attended time from the stored visits of the current feed day. */
export function visitsUsage(db: Promise<Database>): UsageProvider {
  return {
    async attendedMinutesToday(domain, now, timeZone) {
      const visits = await (
        await db
      ).getAllFromIndex('visits', 'byDomainDay', [domain, dayKey(now, timeZone)]);
      const ms = visits
        .flatMap((visit) => visit.segments)
        .reduce((sum, segment) => sum + segment.endedAt - segment.startedAt, 0);
      return Math.floor(ms / 60_000);
    },
  };
}

/**
 * The larger of several readings: live totals lead while a visit is in progress, stored visits
 * carry the day across a browser restart (session storage is cleared then).
 */
export function largestUsage(...providers: UsageProvider[]): UsageProvider {
  return {
    async attendedMinutesToday(domain, now, timeZone) {
      const readings = await Promise.all(
        providers.map((p) => p.attendedMinutesToday(domain, now, timeZone)),
      );
      return Math.max(0, ...readings);
    },
  };
}
