import type { Platform } from '../adapters';
import type { StoredClip } from '../storage/db';
import { demoResult } from './fixtures';

const DAY_MS = 24 * 60 * 60_000;
const CLIP_GAP_MS = 28_000;

/** Six imagined sessions over two weeks, so demo mode can show a full dashboard. */
const SESSIONS: readonly {
  daysAgo: number;
  hour: number;
  platform: Platform;
  clips: number;
  first: number;
}[] = [
  { daysAgo: 13, hour: 21, platform: 'tiktok', clips: 9, first: 2 },
  { daysAgo: 11, hour: 8, platform: 'youtube', clips: 6, first: 5 },
  { daysAgo: 8, hour: 22, platform: 'instagram', clips: 8, first: 0 },
  { daysAgo: 6, hour: 13, platform: 'tiktok', clips: 7, first: 3 },
  { daysAgo: 3, hour: 23, platform: 'instagram', clips: 9, first: 6 },
  { daysAgo: 1, hour: 19, platform: 'tiktok', clips: 8, first: 7 },
];

export function sampleHistory(now: number): StoredClip[] {
  const today = new Date(now);
  return SESSIONS.flatMap((session, s) => {
    const start = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() - session.daysAgo,
    );
    start.setHours(session.hour, 12);
    return Array.from({ length: session.clips }, (_, n) => {
      const clipId = `sample-${s}-${n}`;
      return {
        clipId,
        source: 'demo' as const,
        sessionId: `sample-session-${s}`,
        platform: session.platform,
        recordedAt: start.getTime() + n * CLIP_GAP_MS,
        result: demoResult(clipId, session.first + n),
      };
    });
  }).filter((clip) => clip.recordedAt < now && now - clip.recordedAt < 30 * DAY_MS);
}
