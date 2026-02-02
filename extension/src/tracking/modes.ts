import type { Category, Mode, ModeSegment } from '@neuralfeed/core/domain';

/** A long page becomes deep reading once read at a reading pace for this long (D33). */
export const DEEP_READ_AFTER_MS = 2 * 60_000;
/** A learning or reference site becomes learning once attended this long (D33). */
export const LEARN_AFTER_MS = 30_000;

export interface ModeSignals {
  typing: boolean;
  watching: boolean;
  feed: boolean;
  longText: boolean;
  readingPace: boolean;
  category: Category | null;
}

type CandidateMode = 'deep_read' | 'learn';

/** A mode, or a candidate that becomes its mode only once held for `afterMs` on the page. */
export type ModeDecision =
  { mode: Mode; candidate?: undefined } | { mode: CandidateMode; candidate: { afterMs: number } };

/** The one mode of an attended tick, in priority order (D33). */
export function decideMode(signals: ModeSignals): ModeDecision {
  if (signals.typing) return { mode: 'create' };
  if (signals.watching) return { mode: 'watch' };
  if (signals.feed) return { mode: 'scroll' };
  if (signals.longText && signals.readingPace)
    return { mode: 'deep_read', candidate: { afterMs: DEEP_READ_AFTER_MS } };
  if (signals.category === 'learning' || signals.category === 'reference')
    return { mode: 'learn', candidate: { afterMs: LEARN_AFTER_MS } };
  if (signals.category === 'communication') return { mode: 'communicate' };
  return { mode: 'other' };
}

interface Segment extends ModeSegment {
  /** Candidate time not yet confirmed: it becomes `mode` at the threshold, or `other` when the page ends. */
  held: boolean;
}

/**
 * Collects one page's attended time as ordered mode segments. Candidate time is held until the
 * page has spent its threshold in that candidate, and nothing from the first held segment on is
 * handed out, so segments always leave in time order and never change after leaving.
 */
export function createModeLedger() {
  const segments: Segment[] = [];
  const candidateMs = new Map<Mode, number>();

  const push = (segment: Segment) => {
    const last = segments.at(-1);
    if (
      last?.mode === segment.mode &&
      last.held === segment.held &&
      last.endedAt === segment.startedAt
    )
      last.endedAt = segment.endedAt;
    else segments.push(segment);
  };

  /** Merges neighbours that became alike after held segments were settled. */
  const settle = (mode: Mode, to: Mode) => {
    const settled = segments
      .splice(0)
      .map((segment) =>
        segment.held && segment.mode === mode ? { ...segment, mode: to, held: false } : segment,
      );
    for (const segment of settled) push(segment);
  };

  return {
    /** Credits the attended interval [startedAt, endedAt) to a decision; empty intervals are ignored. */
    add(decision: ModeDecision, startedAt: number, endedAt: number): void {
      if (endedAt <= startedAt) return;
      const { mode, candidate } = decision;
      if (candidate === undefined) {
        push({ mode, startedAt, endedAt, held: false });
        return;
      }
      const total = (candidateMs.get(mode) ?? 0) + endedAt - startedAt;
      candidateMs.set(mode, total);
      const confirmed = total >= candidate.afterMs;
      if (confirmed) settle(mode, mode);
      push({ mode, startedAt, endedAt, held: !confirmed });
    },
    /** Up to `max` settled segments, oldest first, or null when none is ready. */
    take(max: number): ModeSegment[] | null {
      const ready = segments.findIndex((segment) => segment.held);
      const count = Math.min(ready === -1 ? segments.length : ready, max);
      if (count === 0) return null;
      return segments
        .splice(0, count)
        .map(({ mode, startedAt, endedAt }) => ({ mode, startedAt, endedAt }));
    },
    /** The page ended: held time that never reached its threshold counts as `other`. */
    endPage(): void {
      for (const mode of candidateMs.keys()) settle(mode, 'other');
      candidateMs.clear();
    },
  };
}
