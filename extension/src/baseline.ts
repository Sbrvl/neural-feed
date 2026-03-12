/** Clips needed before "vs your usual" is shown. */
export const CALIBRATION_CLIPS = 10;
/** Clips that define "your usual". */
export const BASELINE_WINDOW = 50;

export type Relative =
  | { state: 'calibrating'; clips: number; needed: number }
  | { state: 'empty' }
  | { state: 'ready'; relative: number };

export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const upper = sorted[mid] ?? Number.NaN;
  return sorted.length % 2 === 1 ? upper : ((sorted[mid - 1] ?? Number.NaN) + upper) / 2;
}

/**
 * Sensory share vs your usual: the session's mean sensory_share divided by the median
 * sensory_share of the last BASELINE_WINDOW clips, minus 1.
 *
 * @param sessionShares sensory_share of every clip in the session
 * @param recentShares sensory_share of the most recent clips, newest first
 */
export function relativeToUsual(
  sessionShares: readonly number[],
  recentShares: readonly number[],
): Relative {
  const window = recentShares.slice(0, BASELINE_WINDOW);
  // A zero median gives no scale to compare against, so it counts as still calibrating.
  const usual = window.length >= CALIBRATION_CLIPS ? median(window) : 0;
  if (usual <= 0) {
    return { state: 'calibrating', clips: window.length, needed: CALIBRATION_CLIPS };
  }
  if (sessionShares.length === 0) return { state: 'empty' };
  const mean = sessionShares.reduce((sum, share) => sum + share, 0) / sessionShares.length;
  return { state: 'ready', relative: mean / usual - 1 };
}
