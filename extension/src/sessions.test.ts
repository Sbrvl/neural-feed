import { describe, expect, it } from 'vitest';
import type { StoredClip } from './storage/db';
import { DEMO_RESULTS } from './demo/fixtures';
import { groupSessions, networkDeltas, networkShares } from './sessions';

function clip(sessionId: string, recordedAt: number, index = 0): StoredClip {
  const result = DEMO_RESULTS[index % DEMO_RESULTS.length];
  if (!result) throw new Error('No demo result');
  return {
    clipId: `${sessionId}-${recordedAt}`,
    source: 'server',
    sessionId,
    recordedAt,
    platform: 'instagram',
    result,
  };
}

describe('groupSessions', () => {
  it('groups clips per session, newest session first, clips in order', () => {
    const sessions = groupSessions([clip('a', 5), clip('b', 20), clip('a', 1)]);
    expect(sessions.map((s) => s.sessionId)).toEqual(['b', 'a']);
    expect(sessions[1]?.clips.map((c) => c.recordedAt)).toEqual([1, 5]);
    expect(sessions[1]?.startedAt).toBe(1);
  });
});

describe('networkShares', () => {
  it('sums to one', () => {
    const shares = Object.values(networkShares(clip('a', 1).result));
    expect(shares.reduce((sum, s) => sum + s, 0)).toBeCloseTo(1);
  });
});

describe('networkDeltas', () => {
  it('is zero for a session identical to your usual and null while calibrating', () => {
    const usual = Array.from({ length: 10 }, (_, n) => clip('u', n));
    const deltas = networkDeltas([clip('s', 99)], usual);
    expect(Object.values(deltas ?? {}).every((d) => Math.abs(d) < 1e-9)).toBe(true);
    expect(networkDeltas([clip('s', 99)], usual.slice(0, 9))).toBeNull();
  });
});
