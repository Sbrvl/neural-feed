import { CALIBRATION_CLIPS, median } from '../../baseline';
import type { Relative } from '../../baseline';
import type { StoredClip } from '../../storage/db';
import { groupSessions, sessionRelative, usualWindow } from '../../sessions';
import type { SessionRecord } from '../../sessions';
import { PLATFORM_LABEL, PROFILE_LABEL, formatWhen } from '../../ui/format';
import type { Platform } from '../../adapters';

/** shortcut: the dashboard reads at most this many clips; page through IndexedDB if histories grow past it. */
export const HISTORY_LIMIT = 5_000;

export interface SessionView extends SessionRecord {
  label: string;
  relative: Relative;
  searchText: string;
}

export interface DashboardModel {
  sessions: SessionView[];
  usual: StoredClip[];
  /** Median sensory share of your usual; null until it is calibrated. */
  usualShare: number | null;
  clipCount: number;
}

/**
 * Every session is compared with the same, current "usual" (the last 50 clips), so sessions
 * stay comparable with each other.
 */
export function buildModel(clips: readonly StoredClip[]): DashboardModel {
  const usual = usualWindow(clips);
  const sessions = groupSessions(clips).map((session) => {
    const label = `${formatWhen(session.startedAt)} · ${PLATFORM_LABEL[session.platform]}`;
    const profiles = session.clips.map((clip) => PROFILE_LABEL[clip.result.profile]);
    return {
      ...session,
      label,
      relative: sessionRelative(session.clips, usual),
      searchText: [label, ...profiles].join(' ').toLowerCase(),
    };
  });
  const usualShare =
    usual.length >= CALIBRATION_CLIPS
      ? median(usual.map((clip) => clip.result.sensory_share))
      : null;
  return { sessions, usual, usualShare, clipCount: clips.length };
}

export type PlatformFilter = Platform | 'all';

export function filterSessions(
  sessions: readonly SessionView[],
  query: string,
  platform: PlatformFilter,
): SessionView[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return sessions.filter(
    (session) =>
      (platform === 'all' || session.platform === platform) &&
      words.every((word) => session.searchText.includes(word)),
  );
}

/** The selected session if the filters still show it, else the first one they show. */
export function pickSession(
  visible: readonly SessionView[],
  selectedId: string | undefined,
): SessionView | undefined {
  return visible.find((session) => session.sessionId === selectedId) ?? visible[0];
}
