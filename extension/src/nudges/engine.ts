import { SESSION_GAP_MS, type Mode } from '@neuralfeed/core/domain';
import type { DayKey } from '@neuralfeed/core/time';
import type { AttendedSpan } from '../focus/usage';
import { inQuietHours, nextOccurrence } from './schedule';
import type { NudgeSettings, Reminder } from './schema';

/** At most one reminder or nudge this often, overall (D42). Others are skipped, not queued. */
export const MIN_GAP_MS = 10 * 60_000;

interface Run {
  startedAt: number;
  endedAt: number;
  /** Attended milliseconds in the run, without its gaps. */
  ms: number;
}

/**
 * What the reminders have seen today. Everything but `lastShownAt` resets when the feed day
 * rolls over at 04:00, so goal crossings and reminders start afresh each day.
 */
export interface NudgeState {
  day: DayKey | '';
  /** When the last gated reminder or nudge was shown; kept across days. */
  lastShownAt: number;
  /** goalCrossings' `emitted` for today. */
  goalsEmitted: string[];
  /** Attended milliseconds today, every domain. */
  attendedMs: number;
  /** Per domain, the end of the last span counted, so a resent batch adds nothing. */
  creditedUntil: Record<string, number>;
  /** Per interval reminder, how many of its intervals have been announced today. */
  intervalsFired: Record<string, number>;
  /** The current run in each mode, with gaps under SESSION_GAP_MS. */
  runs: Partial<Record<Mode, Run>>;
  /** Per mode reminder, the start of the run it was last announced for. */
  modeFired: Record<string, number>;
  /** Per domain, the current visit, with gaps under SESSION_GAP_MS. */
  visits: Record<string, { startedAt: number; endedAt: number }>;
  /** Per site reminder, the start of the visit it was last announced for. */
  siteFired: Record<string, number>;
}

export const EMPTY_STATE: NudgeState = {
  day: '',
  lastShownAt: 0,
  goalsEmitted: [],
  attendedMs: 0,
  creditedUntil: {},
  intervalsFired: {},
  runs: {},
  modeFired: {},
  visits: {},
  siteFired: {},
};

/** The state for `day`: unchanged on the same day, reset (keeping lastShownAt) on a new one. */
export function forDay(state: NudgeState, day: DayKey): NudgeState {
  return state.day === day ? state : { ...EMPTY_STATE, day, lastShownAt: state.lastShownAt };
}

/** A reminder whose trigger was met, with the domain the user was on when it was. */
export interface Due {
  reminder: Reminder;
  domain: string | null;
}

/**
 * Folds attended spans from ingest into the state and returns the interval and behaviour
 * reminders they trigger. Idempotent: a resent span is clipped to what was already counted.
 */
export function observeSpans(
  initial: NudgeState,
  spans: readonly AttendedSpan[],
  reminders: readonly Reminder[],
): { state: NudgeState; due: Due[] } {
  let state = initial;
  const due: Due[] = [];
  for (const span of [...spans].sort((a, b) => a.startedAt - b.startedAt)) {
    // A late span from a closed day is too late to remind about.
    if (state.day !== '' && span.day < state.day) continue;
    state = forDay(state, span.day);
    const from = Math.max(span.startedAt, state.creditedUntil[span.domain] ?? 0);
    if (span.endedAt <= from) continue;
    const ms = span.endedAt - from;

    const previous = state.visits[span.domain];
    const visit =
      previous === undefined || from - previous.endedAt >= SESSION_GAP_MS
        ? { startedAt: from, endedAt: span.endedAt }
        : { ...previous, endedAt: span.endedAt };
    const run = state.runs[span.mode];
    const nextRun =
      run === undefined || from - run.endedAt >= SESSION_GAP_MS
        ? { startedAt: from, endedAt: span.endedAt, ms }
        : { ...run, endedAt: span.endedAt, ms: run.ms + ms };
    state = {
      ...state,
      attendedMs: state.attendedMs + ms,
      creditedUntil: { ...state.creditedUntil, [span.domain]: span.endedAt },
      visits: { ...state.visits, [span.domain]: visit },
      runs: { ...state.runs, [span.mode]: nextRun },
    };

    for (const reminder of reminders) {
      if (!reminder.enabled) continue;
      if (reminder.kind === 'interval') {
        const reached = Math.floor(state.attendedMs / (reminder.everyMinutes * 60_000));
        if (reached > (state.intervalsFired[reminder.id] ?? 0)) {
          state = { ...state, intervalsFired: { ...state.intervalsFired, [reminder.id]: reached } };
          due.push({ reminder, domain: span.domain });
        }
      } else if (reminder.kind === 'behaviour') {
        const { trigger } = reminder;
        if (
          trigger.type === 'mode' &&
          trigger.mode === span.mode &&
          nextRun.ms >= trigger.minutes * 60_000 &&
          state.modeFired[reminder.id] !== nextRun.startedAt
        ) {
          state = { ...state, modeFired: { ...state.modeFired, [reminder.id]: nextRun.startedAt } };
          due.push({ reminder, domain: span.domain });
        }
        if (
          trigger.type === 'site' &&
          trigger.domain === span.domain &&
          state.siteFired[reminder.id] !== visit.startedAt
        ) {
          state = { ...state, siteFired: { ...state.siteFired, [reminder.id]: visit.startedAt } };
          due.push({ reminder, domain: span.domain });
        }
      }
    }
  }
  return { state, due };
}

/**
 * Whether a reminder or nudge may be shown at `now`: outside quiet hours and at least
 * MIN_GAP_MS after the last one. A skipped one is dropped, never queued, so none arrive in a burst.
 */
export function mayShow(
  state: NudgeState,
  settings: NudgeSettings,
  now: number,
  timeZone: string,
): boolean {
  return !inQuietHours(settings.quietHours, now, timeZone) && now - state.lastShownAt >= MIN_GAP_MS;
}

const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];

/**
 * The first moment from `now` at which a nudge may be shown: after the 10-minute gap when
 * `rateLimited`, and outside quiet hours.
 */
export function nextAllowedAt(
  state: NudgeState,
  settings: NudgeSettings,
  now: number,
  timeZone: string,
  rateLimited: boolean,
): number {
  const at = rateLimited ? Math.max(now, state.lastShownAt + MIN_GAP_MS) : now;
  const quiet = settings.quietHours;
  if (quiet === null || !inQuietHours(quiet, at, timeZone)) return at;
  return nextOccurrence(EVERY_DAY, quiet.end, at, timeZone) ?? at;
}
