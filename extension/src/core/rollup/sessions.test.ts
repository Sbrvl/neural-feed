import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { MIN_IMPRESSION_MS, SESSION_GAP_MS, SessionSchema } from '../domain';
import type { DayKey } from '../time';
import { continuesSession, sessionise, type FocalVisit } from './sessions';

const focal = (
  id: string,
  startedAt: number,
  length = 5_000,
  platform: FocalVisit['platform'] = 'tiktok',
  day: DayKey = '2026-12-01',
): FocalVisit => ({
  id,
  platform,
  day,
  startedAt,
  endedAt: startedAt + length,
  attendedMs: length,
});

describe('continuesSession', () => {
  const session = { platform: 'tiktok' as const, day: '2026-12-01' as DayKey, endedAt: 1_000 };

  it('needs the same platform, the same day and a gap under SESSION_GAP_MS', () => {
    const next = { platform: 'tiktok' as const, day: session.day };
    expect(continuesSession(session, { ...next, startedAt: 1_000 + SESSION_GAP_MS - 1 })).toBe(
      true,
    );
    expect(continuesSession(session, { ...next, startedAt: 1_000 + SESSION_GAP_MS })).toBe(false);
    expect(continuesSession(session, { ...next, platform: 'reddit', startedAt: 1_500 })).toBe(
      false,
    );
    expect(continuesSession(session, { ...next, day: '2026-12-02', startedAt: 1_500 })).toBe(false);
  });
});

describe('sessionise', () => {
  it('splits at gaps of SESSION_GAP_MS and keeps platforms apart', () => {
    const groups = sessionise([
      focal('c', 20_000 + SESSION_GAP_MS),
      focal('a', 0),
      focal('b', 10_000),
      focal('r', 12_000, 3_000, 'reddit'),
    ]);
    expect(groups.map((group) => group.impressionIds)).toEqual([['a', 'b'], ['r'], ['c']]);
    expect(groups[0]?.session).toMatchObject({
      id: 'a',
      startedAt: 0,
      endedAt: 15_000,
      attendedMs: 10_000,
      impressions: 2,
      fastPasses: 0,
    });
  });

  it('counts visits under MIN_IMPRESSION_MS as fast passes, not impressions', () => {
    const [group] = sessionise([focal('a', 0, MIN_IMPRESSION_MS - 1), focal('b', 2_000)]);
    expect(group?.session).toMatchObject({ id: 'a', impressions: 1, fastPasses: 1 });
    expect(group?.impressionIds).toEqual(['b']);
  });

  it('starts a new session at the 04:00 rollover', () => {
    const groups = sessionise([focal('a', 0), focal('b', 6_000, 5_000, 'tiktok', '2026-12-02')]);
    expect(groups.map((group) => group.session.day)).toEqual(['2026-12-01', '2026-12-02']);
  });

  it('orders visits that start together by id', () => {
    expect(sessionise([focal('b', 0), focal('a', 0)])[0]?.impressionIds).toEqual(['a', 'b']);
  });

  it('gives valid sessions that cover every visit once', async () => {
    await fc.assert(
      fc.property(
        fc.array(
          fc.record({
            gap: fc.integer({ min: 0, max: 2 * SESSION_GAP_MS }),
            length: fc.integer({ min: 1, max: 60_000 }),
            platform: fc.constantFrom('tiktok', 'x'),
          }),
          { maxLength: 60 },
        ),
        (steps) => {
          let at = 0;
          const visits = steps.map((step, index) => {
            at += step.gap;
            const made = focal(`i${index}`, at, step.length, step.platform);
            at += step.length;
            return made;
          });
          const groups = sessionise(visits);
          const counted = groups.reduce(
            (sum, { session }) => sum + session.impressions + session.fastPasses,
            0,
          );
          expect(counted).toBe(visits.length);
          expect(groups.flatMap((group) => group.impressionIds).sort()).toEqual(
            visits
              .filter((v) => v.attendedMs >= MIN_IMPRESSION_MS)
              .map((v) => v.id)
              .sort(),
          );
          for (const { session } of groups)
            expect(SessionSchema.safeParse(session).success).toBe(true);
        },
      ),
    );
  });
});
