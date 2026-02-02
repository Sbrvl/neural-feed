import { MIN_IMPRESSION_MS, SESSION_GAP_MS, type Impression, type Session } from '../domain';

/**
 * A finished focal visit with its feed day: an impression event before the background stores it.
 * Visits shorter than MIN_IMPRESSION_MS are fast passes.
 */
export type FocalVisit = Pick<
  Impression,
  'id' | 'platform' | 'day' | 'startedAt' | 'endedAt' | 'attendedMs'
>;

export interface SessionGroup {
  session: Session;
  /** The focal visits long enough to be impressions, in time order. */
  impressionIds: string[];
}

/**
 * True when a focal visit continues a session: same platform, same feed day, and starting less
 * than SESSION_GAP_MS after the session ends. Sessions never span the 04:00 rollover.
 */
export function continuesSession(
  session: Pick<Session, 'platform' | 'day' | 'endedAt'>,
  visit: Pick<FocalVisit, 'platform' | 'day' | 'startedAt'>,
): boolean {
  return (
    visit.platform === session.platform &&
    visit.day === session.day &&
    visit.startedAt - session.endedAt < SESSION_GAP_MS
  );
}

/**
 * Groups focal visits into sessions: contiguous attended activity on one platform with gaps
 * under SESSION_GAP_MS, within one feed day. A session takes the id and day of its first visit.
 * Its attended time is the sum of its visits' dwell, capped at its length; visits under
 * MIN_IMPRESSION_MS count as fast passes, the rest as impressions.
 */
export function sessionise(visits: readonly FocalVisit[]): SessionGroup[] {
  const sorted = [...visits].sort((a, b) => a.startedAt - b.startedAt || (a.id < b.id ? -1 : 1));
  const open = new Map<Session['platform'], SessionGroup>();
  const groups: SessionGroup[] = [];
  for (const visit of sorted) {
    let group = open.get(visit.platform);
    if (group === undefined || !continuesSession(group.session, visit)) {
      group = {
        session: {
          id: visit.id,
          platform: visit.platform,
          day: visit.day,
          startedAt: visit.startedAt,
          endedAt: visit.endedAt,
          attendedMs: 0,
          impressions: 0,
          fastPasses: 0,
        },
        impressionIds: [],
      };
      open.set(visit.platform, group);
      groups.push(group);
    }
    const { session } = group;
    session.endedAt = Math.max(session.endedAt, visit.endedAt);
    session.attendedMs = Math.min(
      session.attendedMs + visit.attendedMs,
      session.endedAt - session.startedAt,
    );
    if (visit.attendedMs < MIN_IMPRESSION_MS) session.fastPasses += 1;
    else {
      session.impressions += 1;
      group.impressionIds.push(visit.id);
    }
  }
  return groups;
}
