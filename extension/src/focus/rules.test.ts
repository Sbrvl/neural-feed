import { describe, expect, it } from 'vitest';
import {
  FocusSessionSchema,
  SiteRuleSchema,
  activeScheduleEnd,
  isBlocked,
  localInstant,
  nextScheduleBoundary,
  type FocusSession,
  type Override,
  type SiteRule,
} from './rules';

const PARIS = 'Europe/Paris';
/** A Paris wall-clock time in winter (UTC+1). 2026-12-21 is a Monday. */
const winter = (local: string) => Date.parse(`${local}+01:00`);

function rule(partial: Partial<SiteRule> & Pick<SiteRule, 'kind'>): SiteRule {
  return SiteRuleSchema.parse({
    id: 'r1',
    domain: 'reddit.com',
    enabled: true,
    createdAt: 0,
    ...partial,
  });
}

const weekdayMornings = rule({
  kind: 'schedule',
  schedule: { days: [1, 2, 3, 4, 5], start: '09:00', end: '12:00' },
});
/** Friday and Saturday nights, 22:00 to 02:00 the next morning. */
const lateNights = rule({
  kind: 'schedule',
  schedule: { days: [5, 6], start: '22:00', end: '02:00' },
});

const check = (
  rules: SiteRule[],
  now: number,
  options: {
    usage?: number;
    overrides?: Override[];
    session?: FocusSession | null;
    domain?: string;
  } = {},
) =>
  isBlocked(
    options.domain ?? 'reddit.com',
    now,
    rules,
    options.usage ?? 0,
    options.overrides ?? [],
    options.session ?? null,
    PARIS,
  );

describe('isBlocked', () => {
  it.each([
    [
      'Monday 10:00',
      winter('2026-12-21T10:00'),
      { blocked: true, reason: { kind: 'schedule', until: '12:00' } },
    ],
    ['Monday 08:59', winter('2026-12-21T08:59'), { blocked: false, reason: { kind: 'none' } }],
    [
      'Monday 12:00, the end is exclusive',
      winter('2026-12-21T12:00'),
      { blocked: false, reason: { kind: 'none' } },
    ],
    ['Saturday 10:00', winter('2026-12-26T10:00'), { blocked: false, reason: { kind: 'none' } }],
  ])('weekday mornings at %s', (_, now, expected) => {
    expect(check([weekdayMornings], now)).toEqual(expected);
  });

  it.each([
    ['Friday 23:00', winter('2026-12-25T23:00'), true],
    ['Saturday 01:59, still Friday night', winter('2026-12-26T01:59'), true],
    ['Saturday 02:00', winter('2026-12-26T02:00'), false],
    ['Friday 01:00, after a Thursday with no window', winter('2026-12-25T01:00'), false],
    ['Sunday 01:00, after Saturday night', winter('2026-12-27T01:00'), true],
    ['Monday 01:00, after a Sunday with no window', winter('2026-12-28T01:00'), false],
  ])('a schedule crossing midnight at %s', (_, now, blocked) => {
    expect(check([lateNights], now).blocked).toBe(blocked);
  });

  it('follows the wall clock across the spring DST jump (2026-03-29, 02:00 → 03:00 in Paris)', () => {
    const sunday = rule({
      kind: 'schedule',
      schedule: { days: [0], start: '02:00', end: '04:00' },
    });
    // 01:15 UTC is 03:15 local, after the jump.
    expect(check([sunday], Date.parse('2026-03-29T01:15:00Z')).blocked).toBe(true);
    // 00:59 UTC is 01:59 local, just before the jump.
    expect(check([sunday], Date.parse('2026-03-29T00:59:00Z')).blocked).toBe(false);
    // 02:00 UTC is 04:00 local.
    expect(check([sunday], Date.parse('2026-03-29T02:00:00Z')).blocked).toBe(false);
  });

  it('blocks both readings of a repeated hour in the autumn (2026-10-25, 03:00 → 02:00 in Paris)', () => {
    const sunday = rule({
      kind: 'schedule',
      schedule: { days: [0], start: '02:00', end: '02:30' },
    });
    expect(check([sunday], Date.parse('2026-10-25T00:15:00Z')).blocked).toBe(true);
    expect(check([sunday], Date.parse('2026-10-25T01:15:00Z')).blocked).toBe(true);
    expect(check([sunday], Date.parse('2026-10-25T01:45:00Z')).blocked).toBe(false);
  });

  it('ends a window at the second reading of a repeated end time (2026-10-25 in Paris)', () => {
    const night = rule({ kind: 'schedule', schedule: { days: [0], start: '01:00', end: '02:30' } });
    // 00:45 UTC is the first 02:45 reading; the window runs until the second 02:30, 01:30 UTC.
    expect(check([night], Date.parse('2026-10-25T00:45:00Z')).blocked).toBe(true);
    expect(check([night], Date.parse('2026-10-25T01:29:00Z')).blocked).toBe(true);
    expect(check([night], Date.parse('2026-10-25T01:30:00Z')).blocked).toBe(false);
    expect(nextScheduleBoundary([night], Date.parse('2026-10-25T00:40:00Z'), PARIS)).toBe(
      Date.parse('2026-10-25T01:30:00Z'),
    );
  });

  it.each([
    [19, false],
    [20, true],
    [45, true],
  ])('a 20-minute limit after %i minutes', (usage, blocked) => {
    const limit = rule({ kind: 'limit', dailyMinutes: 20 });
    expect(check([limit], winter('2026-12-21T15:00'), { usage })).toEqual(
      blocked
        ? { blocked: true, reason: { kind: 'limit', dailyMinutes: 20 } }
        : { blocked: false, reason: { kind: 'none' } },
    );
  });

  it('lets an override through until it expires', () => {
    const now = winter('2026-12-21T15:00');
    const override: Override = { domain: 'reddit.com', at: now - 60_000, until: now + 240_000 };
    const always = [rule({ kind: 'block' })];
    expect(check(always, now, { overrides: [override] })).toEqual({
      blocked: false,
      reason: { kind: 'override', until: override.until },
    });
    expect(check(always, override.until, { overrides: [override] }).blocked).toBe(true);
    expect(
      check(always, now, { overrides: [{ ...override, feature: 'feature.reddit.all' }] }).blocked,
    ).toBe(true);
  });

  it('blocks subdomains and ignores disabled rules', () => {
    const now = winter('2026-12-21T15:00');
    expect(check([rule({ kind: 'block' })], now, { domain: 'old.reddit.com' }).blocked).toBe(true);
    expect(check([rule({ kind: 'block' })], now, { domain: 'notreddit.com' }).blocked).toBe(false);
    expect(check([rule({ kind: 'block', enabled: false })], now).blocked).toBe(false);
  });

  it('blocks focus-list domains while a session runs, and an always-on block wins', () => {
    const now = winter('2026-12-21T10:30');
    const session = FocusSessionSchema.parse({
      startedAt: now - 60_000,
      endsAt: now + 60_000,
      domains: ['reddit.com'],
    });
    expect(check([], now, { session })).toEqual({
      blocked: true,
      reason: { kind: 'focus', until: session.endsAt },
    });
    expect(check([], session.endsAt, { session }).blocked).toBe(false);
    expect(check([], now, { session, domain: 'youtube.com' }).blocked).toBe(false);
    expect(check([weekdayMornings, rule({ id: 'r2', kind: 'block' })], now).reason).toEqual({
      kind: 'block',
    });
  });
});

describe('schemas', () => {
  it.each([
    ['a limit without a budget', { kind: 'limit' }],
    ['a block with a budget', { kind: 'block', dailyMinutes: 5 }],
    ['a schedule without hours', { kind: 'schedule' }],
    [
      'an empty schedule',
      { kind: 'schedule', schedule: { days: [1], start: '09:00', end: '09:00' } },
    ],
    ['a subdomain', { kind: 'block', domain: 'old.reddit.com' }],
    ['a URL', { kind: 'block', domain: 'https://reddit.com/r/all' }],
  ])('rejects %s', (_, partial) => {
    expect(
      SiteRuleSchema.safeParse({
        id: 'r',
        domain: 'reddit.com',
        enabled: true,
        createdAt: 0,
        ...partial,
      }).success,
    ).toBe(false);
  });
});

describe('schedule boundaries', () => {
  it('finds the instant a local time first occurs, skipping a DST gap', () => {
    expect(localInstant('2026-12-21', '12:00', PARIS)).toBe(winter('2026-12-21T12:00'));
    // 02:30 doesn't exist on 2026-03-29 in Paris; the first instant after it is 03:00 local.
    expect(localInstant('2026-03-29', '02:30', PARIS)).toBe(Date.parse('2026-03-29T01:00:00Z'));
    expect(localInstant('2026-10-25', '02:30', PARIS)).toBe(Date.parse('2026-10-25T00:30:00Z'));
    expect(localInstant('2026-10-25', '02:30', PARIS, { latest: true })).toBe(
      Date.parse('2026-10-25T01:30:00Z'),
    );
    expect(localInstant('2026-12-21', '12:00', PARIS, { latest: true })).toBe(
      winter('2026-12-21T12:00'),
    );
  });

  it('returns the next opening or closing of any enabled window', () => {
    expect(nextScheduleBoundary([weekdayMornings], winter('2026-12-21T10:00'), PARIS)).toBe(
      winter('2026-12-21T12:00'),
    );
    expect(nextScheduleBoundary([weekdayMornings], winter('2026-12-25T12:30'), PARIS)).toBe(
      winter('2026-12-28T09:00'),
    );
    expect(nextScheduleBoundary([lateNights], winter('2026-12-25T23:00'), PARIS)).toBe(
      winter('2026-12-26T02:00'),
    );
    expect(
      nextScheduleBoundary(
        [{ ...weekdayMornings, enabled: false }],
        winter('2026-12-21T10:00'),
        PARIS,
      ),
    ).toBeNull();
  });

  it('reports the end of the active window', () => {
    expect(
      activeScheduleEnd(
        { days: [5, 6], start: '22:00', end: '02:00' },
        winter('2026-12-26T01:00'),
        PARIS,
      ),
    ).toBe('02:00');
  });
});
