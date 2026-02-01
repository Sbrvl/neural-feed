import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { buildDailyRollups } from '@neuralfeed/core/rollup/build';
import type { Mode } from '@neuralfeed/core/domain';
import { dayKey, type DayKey } from '@neuralfeed/core/time';
import { openDatabase, type Database } from '../storage/db';
import { rulesItem } from '../focus/store';
import type { AttendedSpan } from '../focus/usage';
import { isoWeek, registerNudges, SNOOZE_MS, STALE_MS } from './background';
import type { Nudge } from './notifier';
import { saveGoal, saveReminder, setGoalNudges, setQuietHours, setWrapUpTime } from './store';

const TZ = 'Europe/Paris';
const MIN = 60_000;
/** Friday 18 December 2026, 10:00 in Paris. */
const T0 = Date.parse('2026-12-18T10:00:00+01:00');
const TODAY = dayKey(T0, TZ);

let clock: number;
let db: Database;
let shown: Nudge[];
let executeScript: Mock<() => Promise<unknown>>;
let activeUrl: string | undefined;
let ids: number;

const span = (from: number, minutes: number, mode: Mode, domain: string): AttendedSpan => ({
  domain,
  day: TODAY,
  startedAt: T0 + from * MIN,
  endedAt: T0 + (from + minutes) * MIN,
  mode,
});

function start() {
  const hooks = registerNudges({
    db: Promise.resolve(db),
    notifier: {
      show: (nudge) => {
        shown.push(nudge);
        return Promise.resolve();
      },
    },
    now: () => clock,
    timeZone: () => TZ,
    newId: () => `n${++ids}`,
  });
  return hooks;
}

/** The tab and document that reported the time, as ingest passes them. */
const SOURCE = { tabId: 4, documentId: 'doc-1' };

const snoozeAlarms = async () =>
  (await fakeBrowser.alarms.getAll()).filter((a) => a.name.startsWith('nudges:snooze:'));

async function alarm(name: string, scheduledTime = clock) {
  await fakeBrowser.alarms.onAlarm.trigger({ name, scheduledTime, persistAcrossSessions: false });
}

async function seedYoutube(day: DayKey, minutes: number) {
  const startedAt = T0;
  const [rollup] = buildDailyRollups(
    day,
    {
      impressions: [],
      items: new Map(),
      sessions: [],
      visits: [
        {
          id: `v-${day}`,
          domain: 'youtube.com',
          category: 'video',
          day,
          startedAt,
          endedAt: startedAt + minutes * MIN,
          segments: [{ mode: 'watch', startedAt, endedAt: startedAt + minutes * MIN }],
          source: 'browser',
        },
      ],
    },
    { timeZone: TZ, bedtimeMinute: 23 * 60 },
  ).filter((r) => r.scope === 'youtube');
  if (rollup === undefined) throw new Error('no youtube rollup');
  await db.put('daily', rollup);
}

beforeEach(async () => {
  fakeBrowser.reset();
  clock = T0;
  shown = [];
  ids = 0;
  activeUrl = undefined;
  db = await openDatabase(`nudges-${crypto.randomUUID()}`);
  executeScript = vi.fn(() => Promise.resolve<unknown>([{ frameId: 0, result: true }]));
  Object.assign(fakeBrowser.scripting, { executeScript });
  Object.assign(fakeBrowser.tabs, {
    query: vi.fn(() => Promise.resolve([{ id: 4, url: activeUrl }])),
    create: vi.fn(() => Promise.resolve({ id: 5 })),
  });
  Object.assign(fakeBrowser.notifications, { clear: vi.fn(() => Promise.resolve(true)) });
});

describe('time reminders', () => {
  it('schedules the next local time, delivers it and schedules the one after', async () => {
    await saveReminder({
      kind: 'time',
      id: 'plan',
      text: 'What is the plan for the afternoon?',
      enabled: true,
      days: [1, 2, 3, 4, 5],
      at: '14:00',
    });
    const hooks = start();
    await hooks.settled();
    const first = await fakeBrowser.alarms.get('nudges:time:plan');
    expect(first?.scheduledTime).toBe(Date.parse('2026-12-18T14:00:00+01:00'));
    clock = first?.scheduledTime ?? 0;
    await alarm('nudges:time:plan');
    await hooks.settled();
    expect(shown.map((n) => n.body)).toEqual([
      '14:00 weekdays: what is the plan for the afternoon?',
    ]);
    expect((await fakeBrowser.alarms.get('nudges:time:plan'))?.scheduledTime).toBe(
      Date.parse('2026-12-21T14:00:00+01:00'),
    );
  });

  it('skips a time reminder the computer slept through', async () => {
    await saveReminder({
      kind: 'time',
      id: 't',
      text: 'Stretch',
      enabled: true,
      days: [5],
      at: '09:00',
    });
    const hooks = start();
    clock = T0 + STALE_MS;
    await alarm('nudges:time:t', T0 - 1);
    await hooks.settled();
    expect(shown).toEqual([]);
  });

  it('clears alarms for reminders that are removed or turned off', async () => {
    await saveReminder({
      kind: 'time',
      id: 't',
      text: 'Stretch',
      enabled: true,
      days: [5],
      at: '15:00',
    });
    const hooks = start();
    await hooks.settled();
    expect(await fakeBrowser.alarms.get('nudges:time:t')).toBeDefined();
    await saveReminder({
      kind: 'time',
      id: 't',
      text: 'Stretch',
      enabled: false,
      days: [5],
      at: '15:00',
    });
    await vi.waitFor(async () => {
      expect(await fakeBrowser.alarms.get('nudges:time:t')).toBeUndefined();
    });
  });
});

describe('rate limit and quiet hours', () => {
  it('shows at most one reminder every ten minutes and drops the rest', async () => {
    await saveReminder({
      kind: 'interval',
      id: 'i',
      text: 'Look away',
      enabled: true,
      everyMinutes: 30,
    });
    await saveReminder({
      kind: 'behaviour',
      id: 'b',
      text: 'Still what you wanted?',
      enabled: true,
      trigger: { type: 'mode', mode: 'create', minutes: 30 },
      echoIntention: false,
    });
    const hooks = start();
    hooks.attended([span(0, 30, 'create', 'github.com')]);
    await hooks.settled();
    expect(shown).toHaveLength(1);
    clock = T0 + 9 * MIN;
    hooks.attended([span(30, 30, 'create', 'github.com')]);
    await hooks.settled();
    expect(shown).toHaveLength(1);
    clock = T0 + 70 * MIN;
    hooks.attended([span(60, 30, 'create', 'github.com')]);
    await hooks.settled();
    expect(shown).toHaveLength(2);
  });

  it('stays silent in quiet hours', async () => {
    await setQuietHours({ start: '09:00', end: '12:00' });
    await saveReminder({
      kind: 'interval',
      id: 'i',
      text: 'Look away',
      enabled: true,
      everyMinutes: 30,
    });
    const hooks = start();
    hooks.attended([span(0, 30, 'create', 'github.com')]);
    await hooks.settled();
    expect(shown).toEqual([]);
  });
});

describe('behaviour reminders', () => {
  const opening = (domain: string) =>
    saveReminder({
      kind: 'behaviour',
      id: 'open',
      text: 'Still on the task you opened this for?',
      enabled: true,
      trigger: { type: 'site', domain },
      echoIntention: true,
    });

  it('shows the card on the page where allowed, with the intention echoed', async () => {
    activeUrl = 'https://www.reddit.com/r/all';
    await db.put('sessions', {
      id: 's1',
      platform: 'reddit',
      day: TODAY,
      startedAt: T0,
      endedAt: T0 + MIN,
      attendedMs: MIN,
      impressions: 0,
      fastPasses: 0,
      intention: 'check',
    });
    await opening('reddit.com');
    const hooks = start();
    hooks.attended([span(0, 1, 'scroll', 'reddit.com')], SOURCE);
    await hooks.settled();
    expect(shown).toEqual([]);
    expect(executeScript).toHaveBeenCalledWith(
      expect.objectContaining({
        target: { tabId: 4, documentIds: ['doc-1'] },
        args: [
          'Your reminder · on opening reddit.com',
          'Still on the task you opened this for?',
          'You came to check something.',
          expect.any(String),
          expect.arrayContaining(['www.reddit.com', 'www.youtube.com']),
        ],
      }),
    );
  });

  it('snoozes a card answered by message, even after the worker restarted', async () => {
    activeUrl = 'https://www.reddit.com/';
    await opening('reddit.com');
    const first = start();
    first.attended([span(0, 1, 'scroll', 'reddit.com')], SOURCE);
    await first.settled();
    const call = executeScript.mock.calls[0] as unknown as [{ args: string[] }];
    const nonce = call[0].args[3];
    // A new worker: only the top-level listener and storage remain.
    const hooks = start();
    const sender = { id: fakeBrowser.runtime.id, tab: { id: 4 } };
    const answer = async (message: unknown, from: object) => {
      // The listener answers nothing; only its side effects matter.
      const results: unknown[] = await fakeBrowser.runtime.onMessage.trigger(
        message,
        from,
        () => undefined,
      );
      await Promise.all(results);
    };
    await answer({ neuralfeedNudgeCard: 'forged', answer: 'snooze' }, sender);
    await answer({ neuralfeedNudgeCard: nonce, answer: 'snooze' }, { id: 'another-extension' });
    await hooks.settled();
    expect(await snoozeAlarms()).toEqual([]);
    await answer({ neuralfeedNudgeCard: nonce, answer: 'snooze' }, sender);
    await Promise.all([first.settled(), hooks.settled()]);
    expect(await snoozeAlarms()).toHaveLength(1);
  });

  it('never changes a LinkedIn page: the reminder is a notification', async () => {
    activeUrl = 'https://www.linkedin.com/feed/';
    await opening('linkedin.com');
    const hooks = start();
    hooks.attended([span(0, 1, 'scroll', 'linkedin.com')]);
    await hooks.settled();
    expect(executeScript).not.toHaveBeenCalled();
    expect(shown.map((n) => n.body)).toEqual([
      'on opening linkedin.com: still on the task you opened this for?',
    ]);
  });

  it('notifies instead when the user moved to another tab or the document is unknown', async () => {
    activeUrl = 'https://www.reddit.com/';
    await opening('reddit.com');
    const hooks = start();
    hooks.attended([span(0, 1, 'scroll', 'reddit.com')], { tabId: 9, documentId: 'doc-9' });
    await hooks.settled();
    clock += 20 * MIN;
    hooks.attended([span(20, 1, 'scroll', 'reddit.com')], { tabId: 4 });
    await hooks.settled();
    expect(executeScript).not.toHaveBeenCalled();
    expect(shown).toHaveLength(2);
  });

  it('notifies when the page navigated between the check and the injection', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    activeUrl = 'https://www.reddit.com/';
    // Chrome refuses a document that is no longer in the tab.
    executeScript.mockImplementation(() => Promise.reject(new Error('No document with id doc-1')));
    await opening('reddit.com');
    const hooks = start();
    hooks.attended([span(0, 1, 'scroll', 'reddit.com')], SOURCE);
    await hooks.settled();
    expect(executeScript).toHaveBeenCalledWith(
      expect.objectContaining({ target: { tabId: 4, documentIds: ['doc-1'] } }),
    );
    expect(shown).toHaveLength(1);
  });

  it('uses a notification on sites other than the five card platforms', async () => {
    activeUrl = 'https://github.com/notifications';
    await opening('github.com');
    const hooks = start();
    hooks.attended([span(0, 1, 'create', 'github.com')]);
    await hooks.settled();
    expect(executeScript).not.toHaveBeenCalled();
    expect(shown).toHaveLength(1);
  });

  it('notifies when the tab is not one the extension may read', async () => {
    await opening('reddit.com');
    const hooks = start();
    hooks.attended([span(0, 1, 'scroll', 'reddit.com')], SOURCE);
    await hooks.settled();
    expect(executeScript).not.toHaveBeenCalled();
    expect(shown).toHaveLength(1);
  });

  it('drops the fallback when the injection failed too late or in quiet hours', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    activeUrl = 'https://www.reddit.com/';
    await opening('reddit.com');
    executeScript.mockImplementation(() => {
      clock += 3 * MIN;
      return Promise.reject(new Error('the tab was busy'));
    });
    const hooks = start();
    hooks.attended([span(0, 1, 'scroll', 'reddit.com')], SOURCE);
    await hooks.settled();
    expect(executeScript).toHaveBeenCalled();
    expect(shown).toEqual([]);

    await setQuietHours({ start: '10:31', end: '12:00' });
    clock = T0 + 30 * MIN;
    executeScript.mockImplementation(() => {
      clock += MIN;
      return Promise.reject(new Error('no access'));
    });
    hooks.attended([span(20, 1, 'scroll', 'reddit.com')], SOURCE);
    await hooks.settled();
    expect(executeScript).toHaveBeenCalledTimes(2);
    expect(shown).toEqual([]);
  });

  it('notifies when the card cannot be injected', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    activeUrl = 'https://www.reddit.com/';
    executeScript.mockImplementation(() => Promise.reject(new Error('no access')));
    await opening('reddit.com');
    const hooks = start();
    hooks.attended([span(0, 1, 'scroll', 'reddit.com')], SOURCE);
    await vi.waitFor(() => {
      expect(shown).toHaveLength(1);
    });
  });
});

describe('goals', () => {
  const budget = (minutes: number) =>
    saveGoal({
      kind: 'budget',
      id: 'yt',
      target: { type: 'platform', platform: 'youtube' },
      maxMsPerDay: minutes * MIN,
    });

  it('announces a crossing once a day, only when goal nudges are on', async () => {
    await seedYoutube(TODAY, 50);
    await budget(45);
    const hooks = start();
    hooks.rollupsRebuilt([TODAY]);
    await hooks.settled();
    expect(shown).toEqual([]);
    await setGoalNudges(true);
    hooks.rollupsRebuilt([TODAY]);
    await hooks.settled();
    expect(shown.map((n) => n.title)).toEqual(['50 min on YouTube today. Keep going?']);
    clock = T0 + 60 * MIN;
    hooks.rollupsRebuilt([TODAY]);
    await hooks.settled();
    expect(shown).toHaveLength(1);
  });

  it('resets what was announced at the 04:00 rollover', async () => {
    await setGoalNudges(true);
    await budget(45);
    await seedYoutube(TODAY, 50);
    const hooks = start();
    hooks.rollupsRebuilt([TODAY]);
    await hooks.settled();
    const tomorrow = dayKey(T0 + 86_400_000, TZ);
    await seedYoutube(tomorrow, 50);
    clock = T0 + 86_400_000;
    hooks.rollupsRebuilt([tomorrow]);
    await hooks.settled();
    expect(shown).toHaveLength(2);
  });

  it('becomes the warning step of a limit on the same site', async () => {
    await setGoalNudges(true);
    await rulesItem.setValue([
      {
        id: 'r',
        domain: 'youtube.com',
        kind: 'limit',
        dailyMinutes: 60,
        enabled: true,
        createdAt: 0,
      },
    ]);
    await budget(45);
    await seedYoutube(TODAY, 50);
    const hooks = start();
    hooks.rollupsRebuilt([TODAY]);
    await hooks.settled();
    expect(shown.map((n) => [n.title, n.body])).toEqual([
      ['50 min on youtube.com so far. Keep going?', 'The limit is 60 min a day.'],
    ]);
  });

  /** A reminder shown at T0, so the 10-minute gap runs until T0 + 10 min. */
  async function reminderShownAtT0(hooks: ReturnType<typeof start>) {
    await saveReminder({
      kind: 'interval',
      id: 'i',
      text: 'Look away',
      enabled: true,
      everyMinutes: 30,
    });
    hooks.attended([span(0, 30, 'create', 'github.com')]);
    await hooks.settled();
    expect(shown).toHaveLength(1);
  }

  it('retries a crossing the rate limit held back, later the same day', async () => {
    await setGoalNudges(true);
    await seedYoutube(TODAY, 50);
    const hooks = start();
    await reminderShownAtT0(hooks);
    await budget(45);
    clock = T0 + 2 * MIN;
    hooks.rollupsRebuilt([TODAY]);
    await hooks.settled();
    expect(shown).toHaveLength(1);
    const retry = await fakeBrowser.alarms.get('nudges:goals');
    expect(retry?.scheduledTime).toBe(T0 + 10 * MIN);
    clock = T0 + 10 * MIN;
    await alarm('nudges:goals');
    await hooks.settled();
    expect(shown.map((n) => n.title)).toEqual(['Reminder', '50 min on YouTube today. Keep going?']);
  });

  it('shows a limit warning step inside the 10-minute gap', async () => {
    await setGoalNudges(true);
    await rulesItem.setValue([
      {
        id: 'r',
        domain: 'youtube.com',
        kind: 'limit',
        dailyMinutes: 60,
        enabled: true,
        createdAt: 0,
      },
    ]);
    await seedYoutube(TODAY, 50);
    const hooks = start();
    await reminderShownAtT0(hooks);
    await budget(45);
    clock = T0 + 2 * MIN;
    hooks.rollupsRebuilt([TODAY]);
    await hooks.settled();
    expect(shown.map((n) => n.title)).toEqual([
      'Reminder',
      '50 min on youtube.com so far. Keep going?',
    ]);
  });

  it('holds a limit warning step through quiet hours and retries when they end', async () => {
    await setGoalNudges(true);
    await setQuietHours({ start: '09:00', end: '11:00' });
    await rulesItem.setValue([
      {
        id: 'r',
        domain: 'youtube.com',
        kind: 'limit',
        dailyMinutes: 60,
        enabled: true,
        createdAt: 0,
      },
    ]);
    await seedYoutube(TODAY, 50);
    await budget(45);
    const hooks = start();
    hooks.rollupsRebuilt([TODAY]);
    await hooks.settled();
    expect(shown).toEqual([]);
    expect((await fakeBrowser.alarms.get('nudges:goals'))?.scheduledTime).toBe(T0 + 60 * MIN);
  });

  it('says nothing when the limit blocks first', async () => {
    await setGoalNudges(true);
    await rulesItem.setValue([
      {
        id: 'r',
        domain: 'youtube.com',
        kind: 'limit',
        dailyMinutes: 30,
        enabled: true,
        createdAt: 0,
      },
    ]);
    await budget(45);
    await seedYoutube(TODAY, 50);
    const hooks = start();
    hooks.rollupsRebuilt([TODAY]);
    await hooks.settled();
    expect(shown).toEqual([]);
  });
});

describe('reports', () => {
  it('sends the Sunday readout by default, labelled with its scope', async () => {
    const sunday = Date.parse('2026-12-20T18:00:00+01:00');
    await seedYoutube(TODAY, 50);
    const hooks = start();
    await hooks.settled();
    expect((await fakeBrowser.alarms.get('nudges:weekly'))?.scheduledTime).toBe(sunday);
    clock = sunday;
    await alarm('nudges:weekly');
    await hooks.settled();
    expect(shown).toEqual([expect.objectContaining({ title: 'Week 51', route: 'week' })]);
    expect(shown[0]?.body).toMatch(/^Week 51, in Chrome: .*\. Your readout is ready\.$/);
  });

  it('sends the evening wrap-up at the chosen time, skipping an empty day', async () => {
    await setWrapUpTime('21:00');
    const hooks = start();
    await hooks.settled();
    const evening = Date.parse('2026-12-18T21:00:00+01:00');
    expect((await fakeBrowser.alarms.get('nudges:wrapup'))?.scheduledTime).toBe(evening);
    clock = evening;
    await alarm('nudges:wrapup');
    await hooks.settled();
    expect(shown).toEqual([]);
    await seedYoutube(TODAY, 50);
    await alarm('nudges:wrapup');
    await hooks.settled();
    expect(shown.map((n) => n.body)).toEqual(['Today, in Chrome: 0% active, 0 focus blocks.']);
  });

  it('numbers weeks the ISO way', () => {
    expect(isoWeek('2026-12-14')).toBe(51);
    expect(isoWeek('2026-12-28')).toBe(53);
    expect(isoWeek('2027-01-04')).toBe(1);
  });
});

describe('notification actions', () => {
  async function notified() {
    await saveReminder({
      kind: 'interval',
      id: 'i',
      text: 'Look away',
      enabled: true,
      everyMinutes: 30,
    });
    const hooks = start();
    hooks.attended([span(0, 30, 'create', 'github.com')]);
    await hooks.settled();
    const nudge = shown[0];
    if (nudge === undefined) throw new Error('nothing shown');
    return { hooks, nudge };
  }

  it('snoozes for 30 minutes and shows it again', async () => {
    const { hooks, nudge } = await notified();
    await fakeBrowser.notifications.onButtonClicked.trigger(nudge.id, 1);
    await hooks.settled();
    const snooze = await fakeBrowser.alarms.get(`nudges:snooze:${nudge.id}`);
    expect(snooze?.scheduledTime).toBe(clock + SNOOZE_MS);
    clock += SNOOZE_MS;
    await alarm(`nudges:snooze:${nudge.id}`);
    await hooks.settled();
    expect(shown.map((n) => n.body)).toEqual([nudge.body, nudge.body]);
  });

  it('rebuilds lost snooze alarms, and shows a past-due snooze at once', async () => {
    const { hooks, nudge } = await notified();
    await fakeBrowser.notifications.onButtonClicked.trigger(nudge.id, 1);
    await hooks.settled();
    const name = `nudges:snooze:${nudge.id}`;
    await fakeBrowser.alarms.clearAll();
    await fakeBrowser.runtime.onStartup.trigger();
    await hooks.settled();
    expect((await fakeBrowser.alarms.get(name))?.scheduledTime).toBe(clock + SNOOZE_MS);
    expect(shown).toHaveLength(1);

    await fakeBrowser.alarms.clearAll();
    clock += SNOOZE_MS + MIN;
    await fakeBrowser.runtime.onInstalled.trigger({
      reason: 'update',
    } as Browser.runtime.InstalledDetails);
    await hooks.settled();
    expect(shown.map((n) => n.body)).toEqual([nudge.body, nudge.body]);
    expect(await fakeBrowser.alarms.get(name)).toBeUndefined();
  });

  it('keeps a past-due snooze silent in quiet hours', async () => {
    const { hooks, nudge } = await notified();
    await fakeBrowser.notifications.onButtonClicked.trigger(nudge.id, 1);
    await hooks.settled();
    await setQuietHours({ start: '10:31', end: '12:00' });
    await fakeBrowser.alarms.clearAll();
    clock += SNOOZE_MS + 5 * MIN;
    // A new worker start rebuilds what it can.
    const restarted = start();
    await hooks.settled();
    await restarted.settled();
    expect(await fakeBrowser.alarms.get(`nudges:snooze:${nudge.id}`)).toBeUndefined();
    expect(shown).toHaveLength(1);
  });

  it('Done closes it; a click opens the dashboard', async () => {
    const { hooks, nudge } = await notified();
    await fakeBrowser.notifications.onButtonClicked.trigger(nudge.id, 0);
    await hooks.settled();
    expect(fakeBrowser.notifications.clear).toHaveBeenCalledWith(nudge.id);
    expect(await fakeBrowser.alarms.getAll()).not.toContainEqual(
      expect.objectContaining({ name: `nudges:snooze:${nudge.id}` }),
    );
    await fakeBrowser.notifications.onClicked.trigger(nudge.id);
    await hooks.settled();
    expect(fakeBrowser.tabs.create).toHaveBeenCalledWith({
      url: expect.stringMatching(/dashboard\.html#\/today$/) as string,
    });
  });
});
