import {
  ACTIVE_MODES,
  FOCUS_BLOCK_MS,
  FOCUS_GAP_MS,
  SESSION_GAP_MS,
  type Mode,
  type Scope,
} from '../domain';

/**
 * A stretch of attended time on one site or desktop app category, in one (dominant) mode. The
 * day's timeline is these, sorted and never overlapping.
 */
export interface TimelineSegment {
  scope: Scope;
  /** The registrable domain, or `app:<category>` for the desktop. */
  site: string;
  mode: Mode;
  startedAt: number;
  endedAt: number;
  attendedMs: number;
}

/** A change of site or mode after a pause this long or longer is a fresh start, not a switch. */
export const SWITCH_MAX_GAP_MS = SESSION_GAP_MS;

export interface FocusBlock {
  mode: Mode;
  /** The scope of the block's first segment; the rollup there holds its length. */
  scope: Scope;
  startedAt: number;
  endedAt: number;
  /** Attended milliseconds in the block's mode. */
  ms: number;
}

/**
 * Sorts segments by start and trims each to begin where the one before ends, so the timeline
 * never counts the same instant twice. Segments left empty are dropped.
 */
export function normaliseTimeline<T extends TimelineSegment>(segments: readonly T[]): T[] {
  const sorted = [...segments].sort(
    (a, b) => a.startedAt - b.startedAt || a.endedAt - b.endedAt || a.site.localeCompare(b.site),
  );
  const timeline: T[] = [];
  let lastEnd = -Infinity;
  for (const segment of sorted) {
    if (segment.attendedMs <= 0 || segment.endedAt <= lastEnd) continue;
    const startedAt = Math.max(segment.startedAt, lastEnd);
    const attendedMs = Math.min(segment.attendedMs, segment.endedAt - startedAt);
    timeline.push({ ...segment, startedAt, attendedMs });
    lastEnd = segment.endedAt;
  }
  return timeline;
}

/** A change counts as a switch only once the new site and mode have held this long. */
export const SWITCH_MIN_DWELL_MS = 30_000;

/**
 * Counts changes of site or mode, keyed by the scope switched to. Neighbouring segments on the
 * same site in the same mode form one stretch; a stretch counts as a switch when it holds at least
 * SWITCH_MIN_DWELL_MS and differs from the last stretch that did, so a brief flicker away and back
 * is no switch at all. After a pause of SWITCH_MAX_GAP_MS or more, the next stretch is a fresh
 * start. Expects a normalised timeline.
 */
export function countSwitches(timeline: readonly TimelineSegment[]): Map<Scope, number> {
  const stretches: TimelineSegment[] = [];
  for (const segment of timeline) {
    const last = stretches.at(-1);
    if (
      last?.site === segment.site &&
      last.mode === segment.mode &&
      segment.startedAt - last.endedAt < SWITCH_MAX_GAP_MS
    ) {
      last.endedAt = segment.endedAt;
      last.attendedMs += segment.attendedMs;
    } else stretches.push({ ...segment });
  }
  const switches = new Map<Scope, number>();
  let settled: TimelineSegment | null = null;
  let lastEnd = -Infinity;
  for (const stretch of stretches) {
    if (stretch.startedAt - lastEnd >= SWITCH_MAX_GAP_MS) settled = null;
    lastEnd = stretch.endedAt;
    if (stretch.attendedMs < SWITCH_MIN_DWELL_MS) continue;
    if (settled !== null && (settled.site !== stretch.site || settled.mode !== stretch.mode))
      switches.set(stretch.scope, (switches.get(stretch.scope) ?? 0) + 1);
    settled = stretch;
  }
  return switches;
}

/**
 * Finds stretches of at least FOCUS_BLOCK_MS attended in one active mode (creating, deep reading
 * or learning, D39), where every time away from
 * that mode (in another mode, or not attended) is shorter than FOCUS_GAP_MS. Scans left to right
 * and resumes after each block, so blocks never overlap. Expects a normalised timeline.
 */
export function detectFocusBlocks(timeline: readonly TimelineSegment[]): FocusBlock[] {
  const blocks: FocusBlock[] = [];
  let index = 0;
  while (index < timeline.length) {
    const [first, ...rest] = timeline.slice(index);
    if (first === undefined || !ACTIVE_MODES.includes(first.mode)) {
      index += 1;
      continue;
    }
    let endedAt = first.endedAt;
    let ms = first.attendedMs;
    let resume = index + 1;
    for (const [offset, segment] of rest.entries()) {
      if (segment.startedAt - endedAt >= FOCUS_GAP_MS) break;
      if (segment.mode === first.mode) {
        endedAt = segment.endedAt;
        ms += segment.attendedMs;
        resume = index + offset + 2;
      } else if (segment.endedAt - endedAt >= FOCUS_GAP_MS) break;
    }
    if (ms >= FOCUS_BLOCK_MS) {
      blocks.push({
        mode: first.mode,
        scope: first.scope,
        startedAt: first.startedAt,
        endedAt,
        ms,
      });
      index = resume;
    } else index += 1;
  }
  return blocks;
}
