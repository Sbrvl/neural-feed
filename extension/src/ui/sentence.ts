import type { Network } from '../api/schema';
import type { Relative } from '../baseline';

/** Plain names for the seven networks; anatomical, never mental states. */
export const NETWORK_LABEL: Record<Network, string> = {
  visual: 'visual',
  somatomotor: 'motor',
  dorsal_attention: 'dorsal attention',
  salience: 'salience',
  limbic: 'limbic',
  control: 'control',
  default_mode: 'default mode',
};

/** Differences smaller than this read as "close to your usual". */
export const NOTABLE_DELTA = 0.05;

function list(labels: string[]): string {
  return labels.length === 2 ? `${labels[0] ?? ''} and ${labels[1] ?? ''}` : (labels[0] ?? '');
}

/**
 * One sentence describing a session against your usual, built from templates over the
 * data. It names networks and directions only.
 */
export function describeSession(
  relative: Relative,
  deltas: Record<Network, number> | null,
): string {
  if (relative.state === 'calibrating') {
    const left = relative.needed - relative.clips;
    return `Watch ${left} more ${left === 1 ? 'clip' : 'clips'} to set your usual.`;
  }
  if (relative.state === 'empty' || !deltas) {
    return 'Start a session on Instagram, TikTok or YouTube Shorts to compare it with your usual.';
  }
  const ranked = (Object.entries(deltas) as [Network, number][]).sort((a, b) => b[1] - a[1]);
  const higher = ranked.filter(([, d]) => d >= NOTABLE_DELTA).slice(0, 2);
  const lower = ranked
    .filter(([, d]) => d <= -NOTABLE_DELTA)
    .reverse()
    .slice(0, 2);
  const strongest = Math.max(Math.abs(higher[0]?.[1] ?? 0), Math.abs(lower[0]?.[1] ?? 0));
  if (strongest === 0) return 'These clips stayed close to your usual predicted response.';
  const [picked, direction] =
    Math.abs(higher[0]?.[1] ?? 0) >= strongest ? [higher, 'higher'] : [lower, 'lower'];
  const labels = picked.map(([network]) => NETWORK_LABEL[network]);
  return `These clips drove predicted ${list(labels)} response ${direction} than your usual.`;
}
