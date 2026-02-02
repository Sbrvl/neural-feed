import { storage } from '@wxt-dev/storage';
import {
  SESSION_GAP_MS,
  type DailyRollup,
  type Intention,
  type Platform,
} from '@neuralfeed/core/domain';
import { evaluateGoal, goalCrossings, type Goal } from '@neuralfeed/core/goals';
import { PLATFORM_ORIGINS, platformForHost, registrableDomain } from '@neuralfeed/core/hosts';
import { computeMetrics } from '@neuralfeed/core/metrics/registry';
import { todayReadout, weekReadout } from '@neuralfeed/core/readout';
import { weekStart } from '@neuralfeed/core/compare';
import { addDays, dayKey, type DayKey } from '@neuralfeed/core/time';
import { PLATFORMS } from '@neuralfeed/core/domain';
import type { Database } from '../storage/db';
import { rulesItem } from '../focus/store';
import type { AttendedSource, AttendedSpan } from '../focus/usage';
import { CARD_MESSAGE, CardAnswerMessageSchema, showCardInTab, type CardTarget } from './card';
import {
  cardCopy,
  goalCopy,
  reminderCopy,
  reminderWhen,
  weeklyCopy,
  wrapUpCopy,
  type Copy,
  type LimitStep,
  type ReportNumbers,
  type ScopeLabel,
} from './copy';
import {
  EMPTY_STATE,
  forDay,
  mayShow,
  nextAllowedAt,
  observeSpans,
  type Due,
  type NudgeState,
} from './engine';
import { NOTIFICATION_BUTTONS, dashboardUrl, type Notifier, type Nudge } from './notifier';
import { nextOccurrence } from './schedule';
import type { Reminder } from './schema';
import {
  goalsItem,
  listGoals,
  listReminders,
  loadNudgeSettings,
  nudgeSettingsItem,
  remindersItem,
} from './store';

/** Every nudge and snooze alarm's name starts with this. */
export const NUDGE_ALARM_PREFIX = 'nudges:';
const PREFIX = NUDGE_ALARM_PREFIX;
const TIME_ALARM = `${PREFIX}time:`;
const SNOOZE_ALARM = `${PREFIX}snooze:`;
const WRAP_UP_ALARM = `${PREFIX}wrapup`;
const WEEKLY_ALARM = `${PREFIX}weekly`;
/** Retries goal crossings the rate limit or quiet hours held back. */
const GOALS_ALARM = `${PREFIX}goals`;
/** The Sunday readout's time. */
export const WEEKLY_AT = { days: [0], time: '18:00' } as const;
export const SNOOZE_MS = 30 * 60_000;
/** An alarm that fires this late (the computer was asleep) is skipped, not delivered stale. */
export const STALE_MS = 30 * 60_000;
/** A card that could not be shown becomes a notification only within this time. */
export const FALLBACK_MAX_AGE_MS = 2 * 60_000;
/** Notifications remembered for their buttons; Chrome keeps only a few on screen. */
const SHOWN_LIMIT = 20;
/**
 * The platforms where a reminder may appear as a card on the page (spec 6). LinkedIn's pages are
 * never changed (D25), and every other site, sensitive ones included, gets a notification.
 */
export const CARD_PLATFORMS: readonly Platform[] = [
  'youtube',
  'tiktok',
  'instagram',
  'x',
  'reddit',
];
/** The hosts of those platforms, which the injected card checks again on the page. */
const CARD_HOSTS = CARD_PLATFORMS.flatMap((platform) =>
  PLATFORM_ORIGINS[platform].map((origin) =>
    origin.replace(/^https:\/\//, '').replace(/\/\*$/, ''),
  ),
);

const stateItem = storage.defineItem<NudgeState>('local:nudgeState', { fallback: EMPTY_STATE });
interface Pending {
  nudge: Nudge;
  /** Where the card was shown; a snoozed card comes back as a card when the user is still there. */
  card: CardSpot | null;
}
interface CardSpot {
  domain: string;
  header: string;
  title: string;
  body: string;
  /** The tab and document that reported the time; the card goes only there. */
  source?: AttendedSource;
}
const shownItem = storage.defineItem<Pending[]>('session:nudgeShown', { fallback: [] });
/** Cards on pages, by the nonce each was injected with, until answered. */
const cardsItem = storage.defineItem<Record<string, Pending>>('session:nudgeCards', {
  fallback: {},
});
/** Snoozed nudges by alarm name, with when each is due; alarms are rebuilt from it. */
const snoozedItem = storage.defineItem<Record<string, Pending & { until: number }>>(
  'local:nudgeSnoozed',
  { fallback: {} },
);

export interface NudgeDeps {
  db: Promise<Database>;
  notifier: Notifier;
  now(): number;
  timeZone(): string;
  newId(): string;
}

export interface NudgeHooks {
  /** Hears ingest's attended spans, for interval and behaviour reminders; never blocks ingest. */
  attended(spans: readonly AttendedSpan[], source?: AttendedSource): void;
  /** Hears which days' rollups were rebuilt; today's rebuild evaluates the goals. */
  rollupsRebuilt(days: readonly DayKey[]): void;
  /** Resolves once the work queued so far has finished; for tests. */
  settled(): Promise<void>;
}

const domainsOf = (platform: Platform) =>
  PLATFORM_ORIGINS[platform].flatMap((origin) => {
    const domain = registrableDomain(origin.replace(/^https:\/\//, '').replace(/\/\*$/, ''));
    return domain === null ? [] : [domain];
  });

const platformOfDomain = (domain: string) =>
  PLATFORMS.find((platform) => domainsOf(platform).includes(domain)) ?? null;

/** "whole Mac" once the Mac app's time is in the rollups, "in Chrome" otherwise. */
const scopeOf = (rollups: readonly DailyRollup[]): ScopeLabel =>
  rollups.some((rollup) => rollup.scope === 'desktop' && rollup.attendedMs > 0)
    ? 'whole Mac'
    : 'in Chrome';

function reportNumbers(rollups: readonly DailyRollup[]): ReportNumbers {
  const values = computeMetrics({ rollups });
  return {
    activeShare: values.active_share,
    focusBlocks: values.focus_blocks,
    attendedMs: rollups.reduce((sum, rollup) => sum + rollup.attendedMs, 0),
  };
}

/** The ISO week number of the week starting on Monday `start`. */
export function isoWeek(start: DayKey): number {
  const thursday = Date.parse(`${addDays(start, 3)}T00:00:00Z`);
  const january1 = Date.UTC(new Date(thursday).getUTCFullYear(), 0, 1);
  return Math.floor((thursday - january1) / (7 * 86_400_000)) + 1;
}

/**
 * Goals, reminders, the evening wrap-up and the Sunday readout (D32, D42). Every change to the
 * nudge state runs on one queue, so the rate limit and the once-a-day crossings hold.
 */
export function registerNudges(deps: NudgeDeps): NudgeHooks {
  let queue: Promise<unknown> = Promise.resolve();
  const run = (what: string, work: () => Promise<void>) => {
    queue = queue.then(work).catch((error: unknown) => {
      console.error(`NeuralFeed could not ${what}`, error);
    });
  };

  const rollupsBetween = async (from: DayKey, to: DayKey) =>
    (await deps.db).getAllFromIndex('daily', 'byDay', IDBKeyRange.bound(from, to));

  async function remember(pending: Pending) {
    const shown = await shownItem.getValue();
    await shownItem.setValue([...shown, pending].slice(-SHOWN_LIMIT));
  }

  async function snooze(pending: Pending) {
    const name = `${SNOOZE_ALARM}${pending.nudge.id}`;
    const until = deps.now() + SNOOZE_MS;
    await snoozedItem.setValue({
      ...(await snoozedItem.getValue()),
      [name]: { ...pending, until },
    });
    await browser.alarms.create(name, { when: until });
  }

  /** Shows a snoozed nudge again: the user asked for it, so no rate limit, but quiet hours hold. */
  async function deliverSnoozed(name: string) {
    const snoozed = await snoozedItem.getValue();
    const entry = snoozed[name];
    await snoozedItem.setValue(
      Object.fromEntries(Object.entries(snoozed).filter(([key]) => key !== name)),
    );
    if (entry === undefined) return;
    const { nudge: shownNudge, card } = entry;
    await updateState((state) =>
      deliver(state, { nudge: { ...shownNudge, id: deps.newId() }, card }, false),
    );
  }

  /**
   * Where the card may go: the document that reported the time, when its tab is still the active
   * one and shows `domain` on a platform that allows the card.
   */
  async function cardTarget(spot: CardSpot): Promise<CardTarget | null> {
    const documentId = spot.source?.documentId;
    if (spot.source === undefined || documentId === undefined) return null;
    const [tab] = await browser.tabs.query({ active: true, lastFocusedWindow: true });
    // Without a host permission for the tab, Chrome leaves out its URL: no card there.
    const host = tab?.url === undefined ? null : URL.parse(tab.url)?.hostname;
    const platform = host ? platformForHost(host) : null;
    if (tab?.id !== spot.source.tabId || !host || platform === null) return null;
    if (!CARD_PLATFORMS.includes(platform) || registrableDomain(host) !== spot.domain) return null;
    return { tabId: tab.id, documentId, allowedHosts: CARD_HOSTS };
  }

  async function show(pending: Pending) {
    const target = pending.card === null ? null : await cardTarget(pending.card);
    if (pending.card !== null && target !== null) {
      const at = deps.now();
      const nonce = deps.newId();
      const cards = Object.entries(await cardsItem.getValue()).slice(-(SHOWN_LIMIT - 1));
      await cardsItem.setValue({ ...Object.fromEntries(cards), [nonce]: pending });
      try {
        await showCardInTab(target, pending.card, nonce);
        return;
      } catch (error) {
        // Only a failed injection gets here; a card left unanswered never does.
        console.warn('NeuralFeed could not show the reminder card', error);
        if (await mayFallBack(at)) await notify(pending);
        return;
      }
    }
    await notify(pending);
  }

  /** A failed card becomes a notification only while it is fresh and the gate still allows it. */
  async function mayFallBack(at: number): Promise<boolean> {
    const now = deps.now();
    if (now - at > FALLBACK_MAX_AGE_MS) return false;
    const [state, settings] = await Promise.all([stateItem.getValue(), loadNudgeSettings()]);
    return mayShow(state, settings, now, deps.timeZone());
  }

  async function onCardAnswer(nonce: string, answer: string) {
    const cards = await cardsItem.getValue();
    const pending = cards[nonce];
    if (pending === undefined) return;
    await cardsItem.setValue(
      Object.fromEntries(Object.entries(cards).filter(([n]) => n !== nonce)),
    );
    if (answer === 'snooze') await snooze(pending);
  }

  async function notify(pending: Pending) {
    await remember(pending);
    await deps.notifier.show(pending.nudge);
  }

  /** Shows a nudge if quiet hours and, when `rateLimited`, the 10-minute gap allow it. */
  async function deliver(
    state: NudgeState,
    pending: Pending,
    rateLimited: boolean,
  ): Promise<NudgeState> {
    return (await tryDeliver(state, pending, rateLimited)).state;
  }

  async function tryDeliver(state: NudgeState, pending: Pending, rateLimited: boolean) {
    const now = deps.now();
    const settings = await loadNudgeSettings();
    const gate = rateLimited ? state : { ...state, lastShownAt: 0 };
    if (!mayShow(gate, settings, now, deps.timeZone())) return { state, shown: false };
    await show(pending);
    return { state: { ...state, lastShownAt: now }, shown: true };
  }

  const nudge = (copy: Copy, route: Nudge['route']): Nudge => ({
    id: deps.newId(),
    ...copy,
    route,
  });

  async function intentionFor(domain: string): Promise<Intention | null> {
    const platform = platformOfDomain(domain);
    if (platform === null) return null;
    const cursor = await (
      await deps.db
    )
      .transaction('sessions')
      .store.index('byStartedAt')
      .openCursor(null, 'prev');
    const session = cursor?.value;
    if (session?.platform !== platform || session.endedAt < deps.now() - SESSION_GAP_MS)
      return null;
    return session.intention ?? null;
  }

  async function reminderPending(
    { reminder, domain }: Due,
    source?: AttendedSource,
  ): Promise<Pending> {
    const intention =
      reminder.kind === 'behaviour' && reminder.echoIntention && domain !== null
        ? await intentionFor(domain)
        : null;
    const card =
      reminder.kind === 'behaviour' && domain !== null
        ? {
            domain,
            header: `Your reminder · ${reminderWhen(reminder)}`,
            ...cardCopy(reminder, intention),
            ...(source !== undefined && { source }),
          }
        : null;
    return { nudge: nudge(reminderCopy(reminder, intention), 'today'), card };
  }

  async function updateState(change: (state: NudgeState) => Promise<NudgeState>) {
    await stateItem.setValue(await change(await stateItem.getValue()));
  }

  async function limitFor(goal: Goal): Promise<LimitStep | 'blocked_first' | null> {
    if (goal.kind !== 'budget' || goal.target.type !== 'platform') return null;
    const domains = domainsOf(goal.target.platform);
    const limit = (await rulesItem.getValue()).find(
      (rule) =>
        rule.enabled &&
        rule.kind === 'limit' &&
        rule.dailyMinutes !== undefined &&
        domains.includes(rule.domain),
    );
    if (limit?.dailyMinutes === undefined) return null;
    // One thing never brings both a nudge and a block: a goal at or past the limit says nothing.
    return goal.maxMsPerDay < limit.dailyMinutes * 60_000
      ? { domain: limit.domain, dailyMinutes: limit.dailyMinutes }
      : 'blocked_first';
  }

  async function checkGoals() {
    const [settings, goals] = await Promise.all([loadNudgeSettings(), listGoals()]);
    if (!settings.goalNudges || goals.length === 0) return;
    const today = dayKey(deps.now(), deps.timeZone());
    const rollups = await rollupsBetween(today, today);
    await updateState(async (initial) => {
      let state = forDay(initial, today);
      const progress = goals.map((goal) => evaluateGoal(goal, rollups));
      const { crossings } = goalCrossings(progress, state.goalsEmitted);
      let heldBack: boolean | null = null;
      for (const crossing of crossings) {
        const goal = goals.find((g) => g.id === crossing.goalId);
        if (goal === undefined) continue;
        const key = `${crossing.goalId}:${crossing.kind}`;
        const limit = await limitFor(goal);
        let done = limit === 'blocked_first';
        if (limit !== 'blocked_first') {
          const copy = goalCopy(goal, crossing, scopeOf(rollups), limit);
          // A limit's warning step must not be lost: it skips the 10-minute gap, not quiet hours.
          const rateLimited = limit === null;
          const result = await tryDeliver(
            state,
            { nudge: nudge(copy, 'today'), card: null },
            rateLimited,
          );
          state = result.state;
          done = result.shown;
          if (!done) heldBack = (heldBack ?? false) || rateLimited;
        }
        // Marked only once shown, so a held-back crossing is tried again later today.
        if (done) state = { ...state, goalsEmitted: [...state.goalsEmitted, key] };
      }
      if (heldBack !== null) {
        const settings = await loadNudgeSettings();
        await browser.alarms.create(GOALS_ALARM, {
          when: nextAllowedAt(state, settings, deps.now(), deps.timeZone(), heldBack),
        });
      }
      return state;
    });
  }

  async function wrapUp() {
    const today = dayKey(deps.now(), deps.timeZone());
    const rollups = await rollupsBetween(today, today);
    if (todayReadout({ today: rollups, hasHistory: true }).state === 'empty') return;
    const copy = wrapUpCopy(reportNumbers(rollups), scopeOf(rollups));
    await updateState((state) =>
      deliver(state, { nudge: nudge(copy, 'today'), card: null }, false),
    );
  }

  async function weekly() {
    const today = dayKey(deps.now(), deps.timeZone());
    const start = weekStart(today);
    const week = await rollupsBetween(start, addDays(start, 6));
    if (weekReadout({ week, previousWeeks: [], today }).state === 'empty') return;
    const copy = weeklyCopy(isoWeek(start), reportNumbers(week), scopeOf(week));
    await updateState((state) => deliver(state, { nudge: nudge(copy, 'week'), card: null }, false));
  }

  /** Creates the alarms the reminders and reports need and clears the ones they no longer do. */
  async function syncAlarms() {
    const [reminders, settings] = await Promise.all([listReminders(), loadNudgeSettings()]);
    const now = deps.now();
    const zone = deps.timeZone();
    const wanted = new Map<string, number | null>();
    for (const reminder of reminders)
      if (reminder.kind === 'time' && reminder.enabled)
        wanted.set(
          `${TIME_ALARM}${reminder.id}`,
          nextOccurrence(reminder.days, reminder.at, now, zone),
        );
    if (settings.wrapUpAt !== null)
      wanted.set(
        WRAP_UP_ALARM,
        nextOccurrence([0, 1, 2, 3, 4, 5, 6], settings.wrapUpAt, now, zone),
      );
    if (settings.weeklyReadout)
      wanted.set(WEEKLY_ALARM, nextOccurrence(WEEKLY_AT.days, WEEKLY_AT.time, now, zone));
    const alarms = await browser.alarms.getAll();
    // Alarms can be lost (an update, a restored profile); snoozes are rebuilt from storage.
    for (const [name, { until }] of Object.entries(await snoozedItem.getValue())) {
      if (alarms.some((alarm) => alarm.name === name)) continue;
      if (until <= now) await deliverSnoozed(name);
      else await browser.alarms.create(name, { when: until });
    }
    const existing = alarms.filter(
      (alarm) =>
        alarm.name.startsWith(PREFIX) &&
        !alarm.name.startsWith(SNOOZE_ALARM) &&
        alarm.name !== GOALS_ALARM,
    );
    await Promise.all([
      ...existing
        .filter((alarm) => !wanted.has(alarm.name))
        .map((alarm) => browser.alarms.clear(alarm.name)),
      ...[...wanted].map(async ([name, when]) => {
        const current = existing.find((alarm) => alarm.name === name);
        // A due alarm Chrome has yet to fire (after sleep) fires first and reschedules itself.
        if (
          current !== undefined &&
          (current.scheduledTime === when || current.scheduledTime <= now)
        )
          return;
        if (when === null) await browser.alarms.clear(name);
        else await browser.alarms.create(name, { when });
      }),
    ]);
  }

  async function onAlarm(alarm: Browser.alarms.Alarm) {
    const late = deps.now() - alarm.scheduledTime > STALE_MS;
    if (alarm.name.startsWith(SNOOZE_ALARM)) {
      await deliverSnoozed(alarm.name);
      return;
    }
    if (alarm.name.startsWith(TIME_ALARM) && !late) {
      const id = alarm.name.slice(TIME_ALARM.length);
      const reminder = (await listReminders()).find(
        (r): r is Extract<Reminder, { kind: 'time' }> => r.id === id && r.kind === 'time',
      );
      if (reminder?.enabled)
        await updateState(async (state) =>
          deliver(state, await reminderPending({ reminder, domain: null }), true),
        );
    }
    if (alarm.name === WRAP_UP_ALARM && !late) await wrapUp();
    if (alarm.name === WEEKLY_ALARM && !late) await weekly();
    if (alarm.name === GOALS_ALARM) await checkGoals();
    // Chrome drops a one-shot alarm once it fires; clearing it too makes the resync schedule the next.
    await browser.alarms.clear(alarm.name);
    await syncAlarms();
  }

  async function onButton(notificationId: string, index: number) {
    const pending = (await shownItem.getValue()).find((p) => p.nudge.id === notificationId);
    if (pending === undefined) return;
    await browser.notifications.clear(notificationId);
    if (NOTIFICATION_BUTTONS[index] === 'Snooze 30 min') await snooze({ ...pending, card: null });
  }

  async function onClick(notificationId: string) {
    const pending = (await shownItem.getValue()).find((p) => p.nudge.id === notificationId);
    if (pending === undefined) return;
    await browser.notifications.clear(notificationId);
    await browser.tabs.create({ url: dashboardUrl(pending.nudge.route) });
  }

  // Top level, so an answer given after the worker restarted still arrives.
  browser.runtime.onMessage.addListener((message: unknown, sender) => {
    const parsed = CardAnswerMessageSchema.safeParse(message);
    if (!parsed.success || sender.id !== browser.runtime.id || sender.tab === undefined) return;
    const { [CARD_MESSAGE]: nonce, answer } = parsed.data;
    run('answer a reminder card', () => onCardAnswer(nonce, answer));
  });
  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name.startsWith(PREFIX)) run('handle a reminder alarm', () => onAlarm(alarm));
  });
  browser.notifications.onButtonClicked.addListener((id, index) => {
    run('answer a notification', () => onButton(id, index));
  });
  browser.notifications.onClicked.addListener((id) => {
    run('open the dashboard', () => onClick(id));
  });
  const resync = () => {
    run('schedule reminders', syncAlarms);
  };
  browser.runtime.onStartup.addListener(resync);
  browser.runtime.onInstalled.addListener(resync);
  remindersItem.watch(resync);
  nudgeSettingsItem.watch(resync);
  goalsItem.watch(() => {
    run('check goals', checkGoals);
  });
  resync();

  return {
    attended(spans, source) {
      run('check reminders', async () => {
        const reminders = (await listReminders()).filter(
          (reminder) => reminder.enabled && reminder.kind !== 'time',
        );
        if (reminders.length === 0) return;
        await updateState(async (initial) => {
          const { state, due } = observeSpans(initial, spans, reminders);
          let next = state;
          for (const entry of due)
            next = await deliver(next, await reminderPending(entry, source), true);
          return next;
        });
      });
    },
    rollupsRebuilt(days) {
      if (days.includes(dayKey(deps.now(), deps.timeZone()))) run('check goals', checkGoals);
    },
    settled: async () => {
      await queue;
    },
  };
}
