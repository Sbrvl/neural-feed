import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { SESSION_GAP_MS, SessionSchema } from '../domain';
import { continuesSession, sessionise, type SessionisableImpression } from './sessions';

const impression = (
  id: string,
  startedAt: number,
  length = 5_000,
  platform: SessionisableImpression['platform'] = 'tiktok',
): SessionisableImpression => ({
  id,
  platform,
  day: '2026-12-01',
  startedAt,
  endedAt: startedAt + length,
  attendedMs: length,
});

describe('continuesSession', () => {
  it('needs the same platform and a gap under SESSION_GAP_MS', () => {
    const session = { platform: 'tiktok' as const, endedAt: 1_000 };
    expect(
      continuesSession(session, { platform: 'tiktok', startedAt: 1_000 + SESSION_GAP_MS - 1 }),
    ).toBe(true);
    expect(
      continuesSession(session, { platform: 'tiktok', startedAt: 1_000 + SESSION_GAP_MS }),
    ).toBe(false);
    expect(continuesSession(session, { platform: 'reddit', startedAt: 1_500 })).toBe(false);
  });
});

describe('sessionise', () => {
  it('splits at gaps of SESSION_GAP_MS and keeps platforms apart', () => {
    const groups = sessionise([
      impression('c', 20_000 + SESSION_GAP_MS),
      impression('a', 0),
      impression('b', 10_000),
      impression('r', 12_000, 3_000, 'reddit'),
    ]);
    expect(groups.map((group) => group.impressionIds)).toEqual([['a', 'b'], ['r'], ['c']]);
    expect(groups[0]?.session).toMatchObject({
      id: 'a',
      startedAt: 0,
      endedAt: 15_000,
      attendedMs: 10_000,
      impressions: 2,
    });
  });

  it('keeps a session that runs past 04:00 on the day it started', () => {
    const late = { ...impression('b', 60_000), day: '2026-12-02' as const };
    const [group] = sessionise([impression('a', 0), late]);
    expect(group?.session.day).toBe('2026-12-01');
    expect(group?.impressionIds).toEqual(['a', 'b']);
  });

  it('orders impressions that start together by id', () => {
    const groups = sessionise([impression('b', 0), impression('a', 0)]);
    expect(groups[0]?.impressionIds).toEqual(['a', 'b']);
  });

  it('gives valid sessions that cover every impression once', async () => {
    await fc.assert(
      fc.property(
        fc.array(
          fc.record({
            gap: fc.integer({ min: 0, max: 2 * SESSION_GAP_MS }),
            length: fc.integer({ min: 1_000, max: 60_000 }),
            platform: fc.constantFrom('tiktok', 'x'),
          }),
          { maxLength: 60 },
        ),
        (steps) => {
          let at = 0;
          const impressions = steps.map((step, index) => {
            at += step.gap;
            const made = impression(`i${index}`, at, step.length, step.platform);
            at += step.length;
            return made;
          });
          const groups = sessionise(impressions);
          expect(groups.flatMap((group) => group.impressionIds).sort()).toEqual(
            impressions.map((made) => made.id).sort(),
          );
          for (const { session } of groups)
            expect(SessionSchema.safeParse(session).success).toBe(true);
        },
      ),
    );
  });
});
