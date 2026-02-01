import { storage } from '@wxt-dev/storage';
import { RAW_RETENTION_MS } from '@neuralfeed/core/constants';
import { computeMetrics } from '@neuralfeed/core/metrics/registry';
import { dayKey, type DayKey } from '@neuralfeed/core/time';
import { loadTrackingSettings, trackingSettings } from '../background/scopes';
import type { RollupScheduler } from '../background/rollups';
import type { Nudge } from '../nudges/notifier';
import type { Database } from '../storage/db';
import { deleteAllData } from '../storage/forget';
import { CONFIG_ITEMS, createConfigSync } from './config';
import { Connection, Disconnected, HostError, type NativePort } from './connection';
import { ingestAppEvents } from './ingest';
import { desktopConnected, desktopLastSyncAt, desktopWipePending } from './status';
import { dayActivity } from './activity';
import {
  activityMessages,
  CLOSE_GRACE_MS,
  MAX_PULL,
  PROTOCOL_VERSION,
  rollupMessages,
} from './messages';

export { desktopConnected, desktopLastSyncAt };

/**
 * Days whose rollups the app hasn't stored yet, with a generation each change bumps. Generation
 * 0 marks an open day once sent: it goes again, closed, CLOSE_GRACE_MS after it ends.
 */
const unsentDays = storage.defineItem<Record<string, number>>('local:desktopUnsentDays', {
  fallback: {},
});
/** Failed connections in a row, for the backoff, and the last failure logged. */
export const attemptsItem = storage.defineItem<number>('session:desktopAttempts', {
  fallback: 0,
});
const loggedItem = storage.defineItem<string>('session:desktopLogged', { fallback: '' });
/**
 * Set once an app that takes `activity` has been sent every day the extension still has: an
 * app updated to take it gets this week's sites and sessions, not only new days.
 */
const activityBackfilled = storage.defineItem<boolean>('local:desktopActivityBackfilled', {
  fallback: false,
});

/** A random id for this browser profile, so a delete in the app reaches each browser. */
const browserIdItem = storage.defineItem<string>('local:desktopBrowserId', { fallback: '' });

async function browserId(): Promise<string> {
  const stored = await browserIdItem.getValue();
  if (stored !== '') return stored;
  const id = crypto.randomUUID();
  await browserIdItem.setValue(id);
  return id;
}

export const BRIDGE_ALARM = 'neuralfeed-desktop';
/** A sync session (connect, sync, disconnect) runs this often while nothing else starts one. */
export const SESSION_INTERVAL_MS = 2 * 60_000;
/** How often a connection held open for the dashboard syncs. */
export const SYNC_INTERVAL_MS = 30_000;
/** Rebuilt rollups and config edits are sent this long after the last change. */
export const PUSH_DEBOUNCE_MS = 2_000;
/** Chrome fires alarms no sooner than 30 s; retries double from there up to 30 minutes. */
export const RETRY_BASE_MS = 30_000;
export const RETRY_MAX_MS = 30 * 60_000;

export interface BridgeDeps {
  db: Promise<Database>;
  rollups: RollupScheduler;
  /** Opens a port to the host: `browser.runtime.connectNative(HOST_NAME)`. */
  connect(): NativePort;
  /** Why the port closed, read while Chrome reports it (`runtime.lastError`). */
  lastError(): string | undefined;
  /** Whether the optional nativeMessaging permission is granted. */
  hasPermission(): Promise<boolean>;
  extensionVersion: string;
  now(): number;
  timeZone(): Promise<string>;
}

export interface DesktopBridge {
  /**
   * Runs a sync session: connects, syncs and disconnects, unless the connection is held. Does
   * nothing while a connection is open or the permission isn't granted.
   */
  start(): Promise<void>;
  /** Pulls app events, then sends config edits and rollups that changed. */
  sync(): Promise<void>;
  /**
   * Keeps a connection open, syncing every SYNC_INTERVAL_MS, until the returned release is
   * called: for the dashboard, while it is open.
   */
  hold(): () => void;
  /**
   * Has the Mac app post a nudge as a native notification, in a session of its own if none is
   * open. Rejects when the app can't show it now, so the caller shows it in Chrome.
   */
  notify(nudge: Nudge): Promise<void>;
  /** Closes the connection and stops retrying, as when the permission is revoked. */
  stop(): Promise<void>;
  /**
   * Deletes in the app what this browser sent and the shared config, in a session of its own if
   * none is open; queued for the next session when the app can't be reached. 'none' when the app
   * never had anything from here.
   */
  wipe(): Promise<'wiped' | 'queued' | 'none'>;
}

/** Logs a connection problem once, not on every retry: the same message stays quiet. */
async function logOnce(message: string): Promise<void> {
  if ((await loggedItem.getValue()) === message) return;
  await loggedItem.setValue(message);
  console.warn(`NeuralFeed is not connected to the Mac app: ${message}`);
}

function report(error: unknown): void {
  // A closed port is handled where it closes; the next connection retries the work.
  if (error instanceof Disconnected) return;
  if (error instanceof HostError)
    console.warn(`The Mac app refused a request (${error.code})`, error);
  else console.error('NeuralFeed could not sync with the Mac app', error);
}

/**
 * The extension's side of native messaging with the Mac app (docs/desktop.md): pulls desktop
 * app events into the same store as browser events, sends rollups and summaries as they are
 * rebuilt, and keeps rules and settings in step both ways.
 */
export function createDesktopBridge(deps: BridgeDeps): DesktopBridge {
  const configSync = createConfigSync(() => deps.now());
  let link: Connection | null = null;
  let opening: Promise<void> | null = null;
  let syncing: Promise<void> | null = null;
  let interval: ReturnType<typeof setInterval> | undefined;
  let debounce: ReturnType<typeof setTimeout> | undefined;
  /** Set by stop() and by a version mismatch: no retry until the next start(). */
  let stopped = false;
  /** Open dashboards: while any is, the connection stays open. */
  let holders = 0;
  /** The connected app takes `activity` (its hello lists the feature). */
  let sendsActivity = false;

  /** Ends a session cleanly: Chrome reports no disconnect to the side that closes. */
  function end(connection: Connection): void {
    if (link !== connection || holders > 0) return;
    link = null;
    clearInterval(interval);
    interval = undefined;
    connection.disconnect();
  }

  function keepSyncing(): void {
    if (holders > 0 && link !== null && interval === undefined)
      interval = setInterval(() => void sync(), SYNC_INTERVAL_MS);
  }

  async function closed(connection: Connection, error: string | undefined): Promise<void> {
    if (link !== connection) return;
    link = null;
    clearInterval(interval);
    interval = undefined;
    clearTimeout(debounce);
    await desktopConnected.setValue(false);
    if (stopped) return;
    const attempts = await attemptsItem.getValue();
    await attemptsItem.setValue(attempts + 1);
    await logOnce(error ?? 'the app closed the connection');
    await browser.alarms.create(BRIDGE_ALARM, {
      when: deps.now() + Math.min(RETRY_BASE_MS * 2 ** attempts, RETRY_MAX_MS),
    });
  }

  async function open(): Promise<void> {
    if (link !== null) return;
    if (!(await deps.hasPermission())) {
      await desktopConnected.setValue(false);
      return;
    }
    stopped = false;
    const connection: Connection = new Connection(deps.connect(), {
      onConfig: (message) => {
        void configSync.received(message, connection);
      },
      onClose: () => {
        // lastError is only set while Chrome calls this listener.
        const error = deps.lastError();
        closed(connection, error).catch(report);
      },
    });
    link = connection;
    const hello = await connection.request({
      type: 'hello',
      extensionVersion: deps.extensionVersion,
      browserId: await browserId(),
    });
    configSync.connected(hello.features ?? []);
    if (hello.minVersion > PROTOCOL_VERSION || hello.maxVersion < PROTOCOL_VERSION) {
      stopped = true;
      connection.disconnect();
      await logOnce(
        `the app speaks protocol ${hello.minVersion} to ${hello.maxVersion} and this extension ${PROTOCOL_VERSION}; update the older one`,
      );
      return;
    }
    // The user deleted everything in the app: this browser's records go too, then the wipe tells
    // the app they went. Settings, rules and switches stay, as the app's dialog says. A failure
    // leaves the request standing for the next session.
    if (hello.wipeRequested === true) {
      await deleteAllData(await deps.db);
      await sendWipe(connection);
    }
    // The next session; a failure from here on replaces it with a retry.
    await Promise.all([
      desktopConnected.setValue(true),
      browser.alarms.create(BRIDGE_ALARM, { when: deps.now() + SESSION_INTERVAL_MS }),
    ]);
    sendsActivity = hello.features?.includes('activity') ?? false;
    // The first sync sends every day already rolled up, so the app gets the history; so does the
    // first sync with an app that newly takes activity.
    const backfill = sendsActivity && !(await activityBackfilled.getValue());
    if ((await desktopLastSyncAt.getValue()) === null || backfill) {
      const keys = await (await deps.db).getAllKeys('daily');
      await markUnsent([...new Set(keys.map(([day]) => day))]);
      if (sendsActivity) await activityBackfilled.setValue(true);
    }
    await sync();
    // Held for the dashboard, the open port keeps the service worker alive, so a timer will do.
    keepSyncing();
    end(connection);
  }

  let marks: Promise<unknown> = Promise.resolve();
  const serialMarks = (run: () => Promise<void>) => {
    const next = marks.then(run);
    marks = next.catch(report);
    return next;
  };

  const markUnsent = (days: readonly DayKey[]) =>
    serialMarks(async () => {
      const unsent = await unsentDays.getValue();
      await unsentDays.setValue({
        ...unsent,
        ...Object.fromEntries(days.map((day) => [day, (unsent[day] ?? 0) + 1])),
      });
    });

  /** Whether a session has something to send: config edits or rollups not yet sent. */
  async function pending(): Promise<boolean> {
    const unsent = await unsentDays.getValue();
    return Object.values(unsent).some((generation) => generation > 0) || configSync.dirty();
  }

  /** Syncs PUSH_DEBOUNCE_MS after the last change, in a new session if none is open. */
  function soon(): void {
    clearTimeout(debounce);
    debounce = setTimeout(() => {
      if (stopped) return;
      if (link !== null) {
        void sync();
        return;
      }
      // While backing off, the retry alarm brings the change along.
      void (async () => {
        if ((await attemptsItem.getValue()) === 0 && (await pending())) await start();
      })().catch(report);
    }, PUSH_DEBOUNCE_MS);
  }

  function start(): Promise<void> {
    opening ??= open()
      .catch(report)
      .finally(() => {
        opening = null;
      });
    return opening;
  }

  async function pullEvents(connection: Connection): Promise<void> {
    for (;;) {
      const { events } = await connection.request({ type: 'pull', max: MAX_PULL });
      if (events.length === 0) return;
      const ids = await ingestAppEvents(
        { db: deps.db, rollups: deps.rollups, now: deps.now(), timeZone: await deps.timeZone() },
        events,
      );
      if (events.length < MAX_PULL || ids.length === 0) {
        // Acknowledged only once stored: an event lost on the way comes again.
        if (ids.length > 0) await connection.request({ type: 'ack', ids });
        return;
      }
      const { count } = await connection.request({ type: 'ack', ids });
      // An ack that didn't take would bring the same page back forever.
      if (count < ids.length) return;
    }
  }

  async function pushRollups(connection: Connection): Promise<void> {
    const openFrom = dayKey(deps.now() - CLOSE_GRACE_MS, await deps.timeZone());
    const unsent = await unsentDays.getValue();
    const days = (Object.keys(unsent) as DayKey[])
      .filter((day) => (unsent[day] ?? 0) > 0 || day < openFrom)
      .sort();
    if (days.length === 0) return;
    const rollups = (await Promise.all(days.map((day) => deps.rollups.read(day)))).flat();
    const { messages, skipped } = rollupMessages(rollups, openFrom);
    if (skipped > 0)
      console.warn(`NeuralFeed could not send ${skipped} oversized rollups to the Mac app`);
    for (const message of messages) await connection.request(message);
    for (const day of days) {
      const ofDay = rollups.filter((rollup) => rollup.day === day);
      if (ofDay.length > 0)
        await connection.request({
          type: 'summary',
          day,
          data: computeMetrics({ rollups: ofDay }),
        });
    }
    if (sendsActivity) await pushActivity(connection, days);
    await serialMarks(async () => {
      const now = await unsentDays.getValue();
      const sent = (day: string) => days.includes(day as DayKey) && now[day] === unsent[day];
      // A day changed again while sending stays marked; an open day waits to be closed.
      await unsentDays.setValue(
        Object.fromEntries(
          Object.entries(now)
            .filter(([day]) => !(sent(day) && day < openFrom))
            .map(([day, generation]) => [day, sent(day) ? 0 : generation]),
        ),
      );
    });
  }

  /**
   * Sends the days' sites and feed sessions. Only days the extension still has raw records for:
   * an older day would go empty and replace what the app has.
   */
  async function pushActivity(connection: Connection, days: readonly DayKey[]): Promise<void> {
    const oldest = dayKey(deps.now() - RAW_RETENTION_MS, await deps.timeZone());
    const [db, settings] = await Promise.all([deps.db, loadTrackingSettings()]);
    const activity = await Promise.all(
      days.filter((day) => day >= oldest).map((day) => dayActivity(db, day, settings)),
    );
    const { messages, skipped } = activityMessages(activity);
    if (skipped > 0)
      console.warn(`NeuralFeed could not send ${skipped} oversized days of sites to the Mac app`);
    for (const message of messages) await connection.request(message);
  }

  /** Sends the wipe, then starts the shared state again from nothing on both sides. */
  async function sendWipe(connection: Connection): Promise<void> {
    await configSync.wipe(connection);
    await Promise.all([unsentDays.setValue({}), desktopWipePending.setValue(false)]);
  }

  function sync(): Promise<void> {
    const connection = link;
    if (connection === null) return Promise.resolve();
    syncing ??= (async () => {
      try {
        // A queued wipe goes before anything else, so no old config or rollup crosses either way.
        if (await desktopWipePending.getValue()) await sendWipe(connection);
        await pullEvents(connection);
        await configSync.check(connection);
        await pushRollups(connection);
        // A config the app pushed after an answer is applied, and any merge sent, before the end.
        await configSync.idle();
        await desktopLastSyncAt.setValue(deps.now());
        // Only a full sync proves the app works: a host that says hello and then fails backs off.
        await Promise.all([attemptsItem.setValue(0), loggedItem.setValue('')]);
      } catch (error) {
        report(error);
      } finally {
        syncing = null;
      }
    })();
    return syncing;
  }

  deps.rollups.onRebuilt((day) => {
    markUnsent([day]).then(soon, report);
  });
  // Edits made within PUSH_DEBOUNCE_MS of each other go out as one revision.
  for (const item of CONFIG_ITEMS) item.watch(soon);
  // An exclusion reaches days already sent: every day the app may hold goes again without it.
  trackingSettings.watch((next, previous) => {
    const exclusions = (s: typeof next) => JSON.stringify([s.excludedDomains, s.excludedSensitive]);
    if (exclusions(next) === exclusions(previous)) return;
    void (async () => {
      const oldest = dayKey(deps.now() - RAW_RETENTION_MS, await deps.timeZone());
      const keys = await (await deps.db).getAllKeys('daily');
      await markUnsent([...new Set(keys.map(([day]) => day))].filter((day) => day >= oldest));
    })().then(soon, report);
  });

  function hold(): () => void {
    holders++;
    if (link === null) void start();
    else keepSyncing();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      holders--;
      if (link !== null && holders === 0) {
        const connection = link;
        // A sync under way finishes first.
        void (syncing ?? Promise.resolve()).then(() => {
          end(connection);
        });
      }
    };
  }

  return {
    start,
    sync,
    hold,
    async notify(nudge) {
      const release = hold();
      try {
        await start();
        if (link === null) throw new Error('The Mac app is not reachable');
        const { shown } = await link.request({ type: 'notify', ...nudge });
        if (!shown) throw new Error('The Mac app is not running');
      } finally {
        release();
      }
    },
    async wipe() {
      if (link === null && (await desktopLastSyncAt.getValue()) === null) return 'none';
      await desktopWipePending.setValue(true);
      const release = hold();
      try {
        // A new session sends the queued wipe before anything else.
        await start();
        await (syncing ?? Promise.resolve());
        // A session already open may have passed that point.
        if (link !== null && (await desktopWipePending.getValue())) await sendWipe(link);
        return (await desktopWipePending.getValue()) ? 'queued' : 'wiped';
      } catch (error) {
        report(error);
        return 'queued';
      } finally {
        release();
      }
    },
    async stop() {
      stopped = true;
      holders = 0;
      clearTimeout(debounce);
      link?.disconnect();
      link = null;
      clearInterval(interval);
      interval = undefined;
      await Promise.all([
        desktopConnected.setValue(false),
        attemptsItem.setValue(0),
        browser.alarms.clear(BRIDGE_ALARM),
      ]);
    },
  };
}
