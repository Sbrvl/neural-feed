import { SOURCES, type Source } from '@neuralfeed/core/constants';
import type { Impression } from '@neuralfeed/core/domain';
import { chosenForYou } from '@neuralfeed/core/metrics/registry';
import type { DayRange, FeedSession } from '@neuralfeed/ui';
import type { Database } from './db';

/** Core's chosen-for-you share over one session's impressions. */
function chosenShare(impressions: readonly Impression[]): number | null {
  const ms = Object.fromEntries(SOURCES.map((s) => [s, 0])) as Record<Source, number>;
  for (const i of impressions) ms[i.source] += i.attendedMs;
  return chosenForYou(ms);
}

/**
 * The feed sessions that started in the range, with their posts and chosen-for-you share: what
 * the dashboard lists, and what the Mac app is sent.
 */
export async function readFeedSessions(db: Database, range: DayRange): Promise<FeedSession[]> {
  const byDay = IDBKeyRange.bound(range.from, range.to);
  const tx = db.transaction(['sessions', 'impressions']);
  const [sessions, impressions] = await Promise.all([
    tx.objectStore('sessions').index('byDay').getAll(byDay),
    tx.objectStore('impressions').index('byDay').getAll(byDay),
  ]);
  const bySession = new Map<string, Impression[]>();
  for (const i of impressions)
    bySession.set(i.sessionId, [...(bySession.get(i.sessionId) ?? []), i]);
  return sessions.map((s): FeedSession => ({
    id: s.id,
    platform: s.platform,
    day: s.day,
    startedAt: s.startedAt,
    endedAt: s.endedAt,
    attendedMs: s.attendedMs,
    posts: s.impressions,
    chosenShare: chosenShare(bySession.get(s.id) ?? []),
    ...(s.intention ? { intention: s.intention } : {}),
  }));
}
