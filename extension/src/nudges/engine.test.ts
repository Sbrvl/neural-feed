import { describe, expect, it } from 'vitest';
import type { Mode } from '@neuralfeed/core/domain';
import type { DayKey } from '@neuralfeed/core/time';
import type { AttendedSpan } from '../focus/usage';
import {
  EMPTY_STATE,
  forDay,
  MIN_GAP_MS,
  mayShow,
  nextAllowedAt,
  observeSpans,
  type NudgeState,
} from './engine';
import { DEFAULT_NUDGE_SETTINGS, type Reminder } from './schema';

const MIN = 60_000;
const T0 = Date.parse('2026-12-18T10:00:00+01:00');
const DAY = '2026-12-18' as DayKey;
const span = (from: number, minutes: number, mode: Mode = 'scroll', domain = 'reddit.com') =>
  ({
    domain,
    day: DAY,
    startedAt: T0 + from * MIN,
    endedAt: T0 + (from + minutes) * MIN,
    mode,
  }) satisfies AttendedSpan;

const interval: Reminder = {
  kind: 'interval',
  id: 'i',
  text: 'Look away',
  enabled: true,
  everyMinutes: 60,
};
const scroll: Reminder = {
  kind: 'behaviour',
  id: 'm',
  text: 'Still what you wanted?',
  enabled: true,
  trigger: { type: 'mode', mode: 'scroll', minutes: 20 },
  echoIntention: false,
};
const opening: Reminder = {
  kind: 'behaviour',
  id: 's',
  text: 'You came for messages',
  enabled: true,
  trigger: { type: 'site', domain: 'reddit.com' },
  echoIntention: true,
};

function feed(state: NudgeState, spans: AttendedSpan[], reminders: Reminder[]) {
  const result = observeSpans(state, spans, reminders);
  return { state: result.state, due: result.due.map((d) => d.reminder.id) };
}

describe('observeSpans', () => {
  it('fires an interval reminder at each multiple of attended time, not wall time', () => {
    let { state, due } = feed(EMPTY_STATE, [span(0, 30), span(120, 29)], [interval]);
    expect(due).toEqual([]);
    ({ state, due } = feed(state, [span(149, 2, 'create', 'github.com')], [interval]));
    expect(due).toEqual(['i']);
    ({ state, due } = feed(state, [span(151, 58, 'create', 'github.com')], [interval]));
    expect(due).toEqual([]);
    ({ due } = feed(state, [span(209, 1, 'create', 'github.com')], [interval]));
    expect(due).toEqual(['i']);
  });

  it('counts a resent span once', () => {
    const first = feed(EMPTY_STATE, [span(0, 40)], [interval]);
    const again = feed(first.state, [span(0, 40), span(0, 40)], [interval]);
    expect(again.state.attendedMs).toBe(40 * MIN);
    expect(again.due).toEqual([]);
  });

  it('fires a mode reminder once per continuous run, gaps under five minutes included', () => {
    let { state, due } = feed(EMPTY_STATE, [span(0, 10), span(14, 10)], [scroll]);
    expect(due).toEqual(['m']);
    ({ state, due } = feed(state, [span(24, 30)], [scroll]));
    expect(due).toEqual([]);
    // A gap of five minutes or more starts a new run.
    ({ state, due } = feed(state, [span(60, 19)], [scroll]));
    expect(due).toEqual([]);
    ({ due } = feed(state, [span(79, 1)], [scroll]));
    expect(due).toEqual(['m']);
  });

  it('ignores other modes for a mode reminder', () => {
    expect(feed(EMPTY_STATE, [span(0, 30, 'watch')], [scroll]).due).toEqual([]);
  });

  it('fires a site reminder on opening the site, not on every batch', () => {
    let { state, due } = feed(EMPTY_STATE, [span(0, 1)], [opening]);
    expect(due).toEqual(['s']);
    ({ state, due } = feed(state, [span(1, 1), span(4, 1)], [opening]));
    expect(due).toEqual([]);
    ({ due } = feed(state, [span(10, 1)], [opening]));
    expect(due).toEqual(['s']);
    expect(feed(EMPTY_STATE, [span(0, 1, 'scroll', 'x.com')], [opening]).due).toEqual([]);
  });

  it('skips disabled reminders', () => {
    expect(feed(EMPTY_STATE, [span(0, 61)], [{ ...interval, enabled: false }]).due).toEqual([]);
  });

  it('starts afresh on a new feed day and ignores late spans from the day before', () => {
    const { state } = feed({ ...EMPTY_STATE, lastShownAt: 5 }, [span(0, 59)], [interval]);
    const next = { ...span(0, 1), day: '2026-12-19' as DayKey };
    const after = feed(state, [next], [interval]).state;
    expect(after.day).toBe('2026-12-19');
    expect(after.attendedMs).toBe(MIN);
    expect(after.lastShownAt).toBe(5);
    expect(feed(after, [span(70, 60)], [interval]).state.attendedMs).toBe(MIN);
  });
});

describe('forDay', () => {
  it('resets goal crossings at the 04:00 rollover and keeps the rate limit', () => {
    const state = { ...EMPTY_STATE, day: DAY, goalsEmitted: ['g:exceeded'], lastShownAt: 9 };
    expect(forDay(state, DAY)).toBe(state);
    expect(forDay(state, '2026-12-19')).toEqual({
      ...EMPTY_STATE,
      day: '2026-12-19',
      lastShownAt: 9,
    });
  });
});

describe('mayShow', () => {
  const zone = 'Europe/Paris';
  it('allows one every ten minutes', () => {
    const state = { ...EMPTY_STATE, lastShownAt: T0 };
    expect(mayShow(state, DEFAULT_NUDGE_SETTINGS, T0 + MIN_GAP_MS - 1, zone)).toBe(false);
    expect(mayShow(state, DEFAULT_NUDGE_SETTINGS, T0 + MIN_GAP_MS, zone)).toBe(true);
  });
  it('stays silent in quiet hours', () => {
    const settings = { ...DEFAULT_NUDGE_SETTINGS, quietHours: { start: '09:00', end: '11:00' } };
    expect(mayShow(EMPTY_STATE, settings, T0, zone)).toBe(false);
    expect(mayShow(EMPTY_STATE, settings, T0 + 60 * MIN, zone)).toBe(true);
  });
});

describe('nextAllowedAt', () => {
  const zone = 'Europe/Paris';
  const state = { ...EMPTY_STATE, lastShownAt: T0 };
  it('waits for the gap only when rate limited', () => {
    expect(nextAllowedAt(state, DEFAULT_NUDGE_SETTINGS, T0 + MIN, zone, true)).toBe(
      T0 + MIN_GAP_MS,
    );
    expect(nextAllowedAt(state, DEFAULT_NUDGE_SETTINGS, T0 + MIN, zone, false)).toBe(T0 + MIN);
  });
  it('waits for quiet hours to end', () => {
    const settings = { ...DEFAULT_NUDGE_SETTINGS, quietHours: { start: '10:05', end: '11:00' } };
    expect(nextAllowedAt(state, settings, T0 + MIN, zone, true)).toBe(T0 + 60 * MIN);
  });
});
