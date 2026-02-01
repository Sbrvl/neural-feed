import { describe, expect, it } from 'vitest';
import { NETWORKS } from '../api/schema';
import type { Network } from '../api/schema';
import { NETWORK_LABEL, describeSession } from './sentence';

const ready = { state: 'ready', relative: 0.18 } as const;

function deltas(changes: Partial<Record<Network, number>>): Record<Network, number> {
  return { ...Object.fromEntries(NETWORKS.map((n) => [n, 0])), ...changes } as Record<
    Network,
    number
  >;
}

/** Only network names and a direction may vary; no other words can enter the sentence. */
const LABELS = Object.values(NETWORK_LABEL).join('|');
const TEMPLATE = new RegExp(
  `^These clips drove predicted (${LABELS})( and (${LABELS}))? response (higher|lower) than your usual[.]$`,
);

describe('describeSession', () => {
  it('names the two networks that rose most', () => {
    expect(describeSession(ready, deltas({ visual: 0.2, somatomotor: 0.12, salience: 0.06 }))).toBe(
      'These clips drove predicted visual and motor response higher than your usual.',
    );
  });

  it('describes a fall when it is the larger change', () => {
    expect(describeSession(ready, deltas({ visual: 0.06, control: -0.3 }))).toBe(
      'These clips drove predicted control response lower than your usual.',
    );
  });

  it('says so when nothing moved', () => {
    expect(describeSession(ready, deltas({ visual: 0.01, limbic: -0.02 }))).toBe(
      'These clips stayed close to your usual predicted response.',
    );
  });

  it('counts down calibration and invites a first session', () => {
    expect(describeSession({ state: 'calibrating', clips: 9, needed: 10 }, null)).toBe(
      'Watch 1 more clip to set your usual.',
    );
    expect(describeSession({ state: 'empty' }, null)).toMatch(/^Start a session/);
  });

  it('only ever names networks and a direction', () => {
    for (const network of NETWORKS) {
      for (const change of [0.3, -0.3]) {
        expect(describeSession(ready, deltas({ [network]: change }))).toMatch(TEMPLATE);
      }
    }
  });
});
