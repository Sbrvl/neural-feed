import { z } from 'zod';
import { DomainSchema } from '@neuralfeed/core/domain';
import { isRegistrableDomain } from '@neuralfeed/core/hosts';
import { addDays, dayKey, minuteOfDay, type DayKey } from '@neuralfeed/core/time';

const EpochMs = z.number().int().nonnegative();
const LocalTime = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, { error: 'Expected HH:MM' });

/** A registrable domain such as `reddit.com`: rules cover it and all its subdomains. */
export const RuleDomainSchema = DomainSchema.refine(isRegistrableDomain, {
  error: 'Expected a registrable domain, not a subdomain',
});

/** Focus hours: from `start` to `end` local time on the listed days (0 is Sunday). */
export const ScheduleSchema = z
  .object({
    days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
    start: LocalTime,
    /** Earlier than `start` when the window crosses midnight; it then ends the next day. */
    end: LocalTime,
  })
  .refine((schedule) => schedule.start !== schedule.end, {
    error: 'A schedule starts and ends at different times',
    path: ['end'],
  });
export type Schedule = z.infer<typeof ScheduleSchema>;

export const SiteRuleSchema = z
  .object({
    id: z.string().min(1).max(64),
    domain: RuleDomainSchema,
    kind: z.enum(['block', 'limit', 'schedule']),
    dailyMinutes: z.number().int().min(1).max(1440).optional(),
    schedule: ScheduleSchema.optional(),
    enabled: z.boolean(),
    createdAt: EpochMs,
  })
  .refine((rule) => (rule.kind === 'limit') === (rule.dailyMinutes !== undefined), {
    error: 'A limit, and only a limit, has a daily budget',
    path: ['dailyMinutes'],
  })
  .refine((rule) => (rule.kind === 'schedule') === (rule.schedule !== undefined), {
    error: 'A schedule rule, and only a schedule rule, has a schedule',
    path: ['schedule'],
  });
export type SiteRule = z.infer<typeof SiteRuleSchema>;

/** At most this many site rules, here and in the Mac app (desktop/core/src/config.rs). */
export const MAX_SITE_RULES = 500;
export const SiteRulesSchema = z.array(SiteRuleSchema).max(MAX_SITE_RULES);

export const FocusSessionSchema = z
  .object({ startedAt: EpochMs, endsAt: EpochMs, domains: z.array(RuleDomainSchema).max(500) })
  .refine((session) => session.endsAt > session.startedAt, {
    error: 'A focus session ends after it starts',
    path: ['endsAt'],
  });
export type FocusSession = z.infer<typeof FocusSessionSchema>;

/** "Open for 5 minutes": the domain, or one feature on it, is allowed until `until`. */
export const OverrideSchema = z.object({
  domain: RuleDomainSchema,
  /** Set when the override is for a feature block (see hide.ts) rather than a site rule. */
  feature: z.string().min(1).max(64).optional(),
  until: EpochMs,
  at: EpochMs,
});
export type Override = z.infer<typeof OverrideSchema>;

export type BlockReason =
  | { kind: 'block' }
  | { kind: 'focus'; until: number }
  | { kind: 'schedule'; until: string }
  | { kind: 'limit'; dailyMinutes: number };

export type Decision =
  | { blocked: true; reason: BlockReason }
  | { blocked: false; reason: { kind: 'override'; until: number } | { kind: 'none' } };

/** True when `domain` is `ruleDomain` or one of its subdomains. */
export function coversDomain(ruleDomain: string, domain: string): boolean {
  return domain === ruleDomain || domain.endsWith(`.${ruleDomain}`);
}

const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** The local calendar date at `ts`; feed days roll over at 04:00, calendar days at midnight. */
export function calendarDay(ts: number, timeZone: string): DayKey {
  const feedDay = dayKey(ts, timeZone);
  return minuteOfDay(ts, timeZone) < 4 * 60 ? addDays(feedDay, 1) : feedDay;
}

const weekday = (day: DayKey) => new Date(`${day}T00:00:00Z`).getUTCDay();

/**
 * The schedule window that opens on `day`: from the first reading of its start to the last
 * reading of its end, so a repeated hour in the autumn never ends a window early.
 */
function windowOn(schedule: Schedule, day: DayKey, timeZone: string): [number, number] {
  const crosses = toMinutes(schedule.end) < toMinutes(schedule.start);
  return [
    localInstant(day, schedule.start, timeZone),
    localInstant(crosses ? addDays(day, 1) : day, schedule.end, timeZone, { latest: true }),
  ];
}

/** The end time of the schedule window that holds `now`, or null outside it. */
export function activeScheduleEnd(
  schedule: Schedule,
  now: number,
  timeZone: string,
): string | null {
  const today = calendarDay(now, timeZone);
  const open = [addDays(today, -1), today].some((day) => {
    if (!schedule.days.includes(weekday(day))) return false;
    const [from, to] = windowOn(schedule, day, timeZone);
    return from <= now && now < to;
  });
  return open ? schedule.end : null;
}

/**
 * Whether `domain` is blocked at `now`. An active override wins; then an always-on block, a
 * running focus session, a schedule window and a spent daily limit, in that order.
 * `usageMinutesToday` is today's attended minutes on the domain.
 */
export function isBlocked(
  domain: string,
  now: number,
  rules: readonly SiteRule[],
  usageMinutesToday: number,
  overrides: readonly Override[],
  focusSession: FocusSession | null,
  timeZone: string,
): Decision {
  const override = overrides.find(
    (o) =>
      o.feature === undefined && coversDomain(o.domain, domain) && o.at <= now && now < o.until,
  );
  if (override) return { blocked: false, reason: { kind: 'override', until: override.until } };
  const matching = rules.filter((rule) => rule.enabled && coversDomain(rule.domain, domain));
  if (matching.some((rule) => rule.kind === 'block'))
    return { blocked: true, reason: { kind: 'block' } };
  if (
    focusSession &&
    focusSession.startedAt <= now &&
    now < focusSession.endsAt &&
    focusSession.domains.some((d) => coversDomain(d, domain))
  )
    return { blocked: true, reason: { kind: 'focus', until: focusSession.endsAt } };
  for (const rule of matching) {
    const until = rule.schedule ? activeScheduleEnd(rule.schedule, now, timeZone) : null;
    if (until !== null) return { blocked: true, reason: { kind: 'schedule', until } };
  }
  for (const rule of matching) {
    if (rule.dailyMinutes !== undefined && usageMinutesToday >= rule.dailyMinutes)
      return { blocked: true, reason: { kind: 'limit', dailyMinutes: rule.dailyMinutes } };
  }
  return { blocked: false, reason: { kind: 'none' } };
}

/**
 * The first instant whose local wall clock reads `time` on `day` or later. In a DST gap that
 * is the first instant after the jump. In a repeated hour it is the first reading, or the second
 * with `latest`.
 */
export function localInstant(
  day: DayKey,
  time: string,
  timeZone: string,
  { latest = false }: { latest?: boolean } = {},
): number {
  const target = `${day} ${time}`;
  const wall = (ts: number) => {
    const minute = minuteOfDay(ts, timeZone);
    const hh = String(Math.floor(minute / 60)).padStart(2, '0');
    const mm = String(minute % 60).padStart(2, '0');
    return `${calendarDay(ts, timeZone)} ${hh}:${mm}`;
  };
  const guess = Date.parse(`${day}T${time}:00Z`);
  // Every zone's offset lies within 15 hours of UTC, so the reading crosses the target between.
  let low = guess - 15 * 3_600_000;
  let high = guess + 15 * 3_600_000;
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (wall(middle) >= target) high = middle;
    else low = middle;
  }
  // shortcut: assumes the repeated hour is a whole hour; Lord Howe's 30-minute shift is not handled.
  const second = high + 3_600_000;
  return latest && wall(high) === target && wall(second) === target ? second : high;
}

/** The next instant after `now` at which any enabled schedule window opens or closes. */
export function nextScheduleBoundary(
  rules: readonly SiteRule[],
  now: number,
  timeZone: string,
): number | null {
  const today = calendarDay(now, timeZone);
  let next: number | null = null;
  for (const rule of rules) {
    const schedule = rule.schedule;
    if (!rule.enabled || !schedule) continue;
    for (let offset = -1; offset <= 7; offset++) {
      const day = addDays(today, offset);
      if (!schedule.days.includes(weekday(day))) continue;
      for (const at of windowOn(schedule, day, timeZone))
        if (at > now && (next === null || at < next)) next = at;
    }
  }
  return next;
}
