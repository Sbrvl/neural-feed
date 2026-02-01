import { dayKey } from '../core/time';
import type { Database } from '../storage/db';

/** Today's attended minutes on a registrable domain, for daily limits. */
export interface UsageProvider {
  attendedMinutesToday(domain: string, now: number, timeZone: string): Promise<number>;
}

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
