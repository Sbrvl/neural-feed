import { SESSION_GAP_MS, type Impression, type Session } from '../domain';

/** What sessionising needs from an impression. */
export type SessionisableImpression = Pick<
  Impression,
  'id' | 'platform' | 'day' | 'startedAt' | 'endedAt' | 'attendedMs'
>;

export interface SessionGroup {
  session: Session;
  /** The impressions in the session, in time order. */
  impressionIds: string[];
}

/** True when an impression on the same platform starts less than SESSION_GAP_MS after a session ends. */
export function continuesSession(
  session: Pick<Session, 'platform' | 'endedAt'>,
  impression: Pick<Impression, 'platform' | 'startedAt'>,
): boolean {
  return (
    impression.platform === session.platform &&
    impression.startedAt - session.endedAt < SESSION_GAP_MS
  );
}

/**
 * Groups feed impressions into sessions: contiguous attended activity on one platform with gaps
 * under SESSION_GAP_MS. A session takes the id and day of its first impression and never splits
 * across days. Its attended time is the sum of its impressions' dwell, capped at its length.
 */
export function sessionise(impressions: readonly SessionisableImpression[]): SessionGroup[] {
  const sorted = [...impressions].sort(
    (a, b) => a.startedAt - b.startedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  const open = new Map<Session['platform'], SessionGroup>();
  const groups: SessionGroup[] = [];
  for (const impression of sorted) {
    const current = open.get(impression.platform);
    if (current !== undefined && continuesSession(current.session, impression)) {
      const { session } = current;
      session.endedAt = Math.max(session.endedAt, impression.endedAt);
      session.attendedMs = Math.min(
        session.attendedMs + impression.attendedMs,
        session.endedAt - session.startedAt,
      );
      session.impressions += 1;
      current.impressionIds.push(impression.id);
      continue;
    }
    const group: SessionGroup = {
      session: {
        id: impression.id,
        platform: impression.platform,
        day: impression.day,
        startedAt: impression.startedAt,
        endedAt: impression.endedAt,
        attendedMs: impression.attendedMs,
        impressions: 1,
      },
      impressionIds: [impression.id],
    };
    open.set(impression.platform, group);
    groups.push(group);
  }
  return groups;
}
