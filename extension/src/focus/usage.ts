import { storage } from '@wxt-dev/storage';
import type { Mode } from '@neuralfeed/core/domain';
import { dayKey, type DayKey } from '@neuralfeed/core/time';
import type { Database } from '../storage/db';

/** Today's attended minutes on a registrable domain, for daily limits. */
export interface UsageProvider {
  attendedMinutesToday(domain: string, now: number, timeZone: string): Promise<number>;
}

/** A stretch of attended time on a registrable domain, inside one feed day. */
export interface AttendedSpan {
  domain: string;
  day: DayKey;
  startedAt: number;
  endedAt: number;
  /** The mode the time went to, for behaviour reminders. */
  mode: Mode;
}

/** The tab and document whose content script reported the time. */
export interface AttendedSource {
  tabId: number;
  documentId?: string;
}

/**
 * Where tracking reports attended time as it arrives, before visits are stored: ingest calls it
 * for each batch, by batch id, with the batch's attended spans.
 */
export interface AttendedTimeSink {
  /** Counts each batch id once, however often it is resent. */
  addAttended(
    batchId: string,
    spans: readonly AttendedSpan[],
    source?: AttendedSource,
  ): Promise<void>;
}

/** Batch ids remembered for de-duplication; content scripts resend within seconds. */
export const LIVE_BATCH_IDS = 500;

interface LiveTotals {
  day: string;
  ms: Record<string, number>;
  /** Per domain, the end of the last span counted, so overlapping tabs never count twice. */
  creditedUntil: Record<string, number>;
  batchIds: string[];
}

/** Live totals for the current feed day only. */
const liveItem = storage.defineItem<LiveTotals>('session:focusAttended', {
  fallback: { day: '', ms: {}, creditedUntil: {}, batchIds: [] },
});

/** Attended time kept in session storage, so it survives service worker restarts. */
export const liveUsage: AttendedTimeSink & UsageProvider = {
  async addAttended(batchId, spans) {
    const live = await liveItem.getValue();
    if (live.batchIds.includes(batchId)) return;
    let { day, ms, creditedUntil } = live;
    for (const span of [...spans].sort((a, b) => a.startedAt - b.startedAt)) {
      // An older day's report is too late to matter for a limit; a new day starts from zero.
      if (span.day < day) continue;
      if (span.day > day) [day, ms, creditedUntil] = [span.day, {}, {}];
      const from = Math.max(span.startedAt, creditedUntil[span.domain] ?? 0);
      if (span.endedAt <= from) continue;
      ms = { ...ms, [span.domain]: (ms[span.domain] ?? 0) + span.endedAt - from };
      creditedUntil = { ...creditedUntil, [span.domain]: span.endedAt };
    }
    // One write holds the time and the batch id, so a resend adds nothing and a failed write nothing.
    await liveItem.setValue({
      day,
      ms,
      creditedUntil,
      batchIds: [...live.batchIds, batchId].slice(-LIVE_BATCH_IDS),
    });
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
