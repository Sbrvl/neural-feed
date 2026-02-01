import { NETWORKS } from './api/schema';
import type { AnalysisResult, Network } from './api/schema';
import type { Platform } from './adapters';
import { BASELINE_WINDOW, CALIBRATION_CLIPS, median, relativeToUsual } from './baseline';
import type { Relative } from './baseline';
import type { StoredClip } from './storage/db';

export interface SessionRecord {
  sessionId: string;
  platform: Platform;
  startedAt: number;
  /** Clips in recording order. */
  clips: StoredClip[];
}

/** Groups clips into sessions, newest session first. */
export function groupSessions(clips: readonly StoredClip[]): SessionRecord[] {
  const bySession = new Map<string, StoredClip[]>();
  for (const clip of clips) {
    bySession.set(clip.sessionId, [...(bySession.get(clip.sessionId) ?? []), clip]);
  }
  return [...bySession.entries()]
    .map(([sessionId, members]) => {
      const ordered = members.sort((a, b) => a.recordedAt - b.recordedAt);
      const first = ordered[0];
      if (!first) throw new Error(`Session ${sessionId} has no clips.`);
      return { sessionId, platform: first.platform, startedAt: first.recordedAt, clips: ordered };
    })
    .sort((a, b) => b.startedAt - a.startedAt);
}

/** The clips that define "your usual": the most recent ones, newest first. */
export function usualWindow(clips: readonly StoredClip[]): StoredClip[] {
  return [...clips].sort((a, b) => b.recordedAt - a.recordedAt).slice(0, BASELINE_WINDOW);
}

const sensoryShares = (clips: readonly StoredClip[]) => clips.map((c) => c.result.sensory_share);

export function sessionRelative(
  session: readonly StoredClip[],
  usual: readonly StoredClip[],
): Relative {
  return relativeToUsual(sensoryShares(session), sensoryShares(usual));
}

export interface SessionReading {
  relative: Relative;
  deltas: Record<Network, number> | null;
}

/** How a session compares with your usual, overall and per network. */
export function readSession(
  session: readonly StoredClip[],
  usual: readonly StoredClip[],
): SessionReading {
  return { relative: sessionRelative(session, usual), deltas: networkDeltas(session, usual) };
}

export function networkShares(result: AnalysisResult): Record<Network, number> {
  const total = NETWORKS.reduce((sum, network) => sum + result.networks[network], 0);
  return Object.fromEntries(
    NETWORKS.map((network) => [network, total === 0 ? 0 : result.networks[network] / total]),
  ) as Record<Network, number>;
}

/**
 * Each network's share of the predicted response in `clips`, relative to its median share in
 * your usual clips. Null while calibrating.
 */
export function networkDeltas(
  clips: readonly StoredClip[],
  usual: readonly StoredClip[],
): Record<Network, number> | null {
  if (clips.length === 0 || usual.length < CALIBRATION_CLIPS) return null;
  const shares = clips.map((clip) => networkShares(clip.result));
  const usualShares = usual.map((clip) => networkShares(clip.result));
  return Object.fromEntries(
    NETWORKS.map((network) => {
      const mean = shares.reduce((sum, s) => sum + s[network], 0) / shares.length;
      const typical = median(usualShares.map((s) => s[network]));
      return [network, typical > 0 ? mean / typical - 1 : 0];
    }),
  ) as Record<Network, number>;
}
