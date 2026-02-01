import { PLATFORM_DOMAINS } from '@neuralfeed/core/constants';
import type { DayKey } from '@neuralfeed/core/time';
import { isExcluded, type TrackingSettings } from '../background/scopes';
import type { Database } from '../storage/db';
import { readFeedSessions } from '../storage/feed-sessions';
import type { WireActivity, WireSite } from './messages';

/**
 * A day's sites and feed sessions for the Mac app: attended time per registrable domain by mode,
 * from the browser's visits only (the app has its own spans), with every excluded domain and
 * sensitive category left out, as the extension leaves them out of what it records, and the
 * sessions of a platform whose domain is excluded.
 */
export async function dayActivity(
  db: Database,
  day: DayKey,
  settings: TrackingSettings,
): Promise<WireActivity> {
  const [visits, sessions] = await Promise.all([
    db.getAllFromIndex('visits', 'byDay', day),
    readFeedSessions(db, { from: day, to: day }),
  ]);
  const sites = new Map<string, WireSite>();
  for (const visit of visits) {
    const { domain, category } = visit;
    if (domain === undefined || isExcluded(settings, domain, category)) continue;
    const site = sites.get(domain) ?? { domain, category, msByMode: {} };
    for (const { mode, startedAt, endedAt } of visit.segments)
      site.msByMode[mode] = (site.msByMode[mode] ?? 0) + endedAt - startedAt;
    sites.set(domain, site);
  }
  return {
    day,
    sites: [...sites.values()],
    // The day is the message's own.
    sessions: sessions
      .filter((s) => !settings.excludedDomains.includes(PLATFORM_DOMAINS[s.platform]))
      .map((s) => ({
        id: s.id,
        platform: s.platform,
        startedAt: s.startedAt,
        endedAt: s.endedAt,
        attendedMs: s.attendedMs,
        posts: s.posts,
        chosenShare: s.chosenShare,
        ...(s.intention ? { intention: s.intention } : {}),
      })),
  };
}
