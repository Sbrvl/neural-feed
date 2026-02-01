import { storage } from '@wxt-dev/storage';
import { computeMetrics } from '@neuralfeed/core/metrics/registry';
import { dayKey, type DayKey } from '@neuralfeed/core/time';
import type { RollupScheduler } from '../background/rollups';
import type { Database } from '../storage/db';
import { CONFIG_ITEMS, createConfigSync } from './config';
import { Connection, Disconnected, HostError, type NativePort } from './connection';
import { ingestAppEvents } from './ingest';
import { desktopConnected, desktopLastSyncAt, desktopWipePending } from './status';
import { CLOSE_GRACE_MS, MAX_PULL, PROTOCOL_VERSION, rollupMessages } from './messages';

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

export const BRIDGE_ALARM = 'neuralfeed-desktop';
/** How often an open connection pulls app events and sends what changed. */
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
  /** Connects, unless a connection is open or the permission isn't granted. */
  start(): Promise<void>;
  /** Pulls app events, then sends config edits and rollups that changed. */
  sync(): Promise<void>;
  /** Closes the connection and stops retrying, as when the permission is revoked. */
  stop(): Promise<void>;
  /**
   * Deletes in the app what this browser sent and the shared config: at once when connected,
   * else queued for the next connection. 'none' when the app never had anything from here.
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

  async function closed(connection: Connection, error: string | undefined): Promise<void> {
    if (link !== connection) return;
    link = null;
    clearInterval(interval);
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
    configSync.connected();
    const hello = await connection.request({
      type: 'hello',
      extensionVersion: deps.extensionVersion,
    });
    if (hello.minVersion > PROTOCOL_VERSION || hello.maxVersion < PROTOCOL_VERSION) {
      stopped = true;
      connection.disconnect();
      await logOnce(
        `the app speaks protocol ${hello.minVersion} to ${hello.maxVersion} and this extension ${PROTOCOL_VERSION}; update the older one`,
      );
      return;
    }
    await Promise.all([desktopConnected.setValue(true), browser.alarms.clear(BRIDGE_ALARM)]);
    // The first sync sends every day already rolled up, so the app gets the history.
    if ((await desktopLastSyncAt.getValue()) === null) {
      const keys = await (await deps.db).getAllKeys('daily');
      await markUnsent([...new Set(keys.map(([day]) => day))]);
    }
    // The open port keeps the service worker alive, so a timer is enough here.
    interval = setInterval(() => void sync(), SYNC_INTERVAL_MS);
    await sync();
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

  function soon(): void {
    if (link === null) return;
    clearTimeout(debounce);
    debounce = setTimeout(() => void sync(), PUSH_DEBOUNCE_MS);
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
  for (const item of CONFIG_ITEMS)
    item.watch(() => {
      if (link !== null) configSync.changed(link).catch(report);
    });

  return {
    start() {
      opening ??= open()
        .catch(report)
        .finally(() => {
          opening = null;
        });
      return opening;
    },
    sync,
    async wipe() {
      if (link === null && (await desktopLastSyncAt.getValue()) === null) return 'none';
      await desktopWipePending.setValue(true);
      if (syncing) await syncing;
      const connection = link;
      if (connection === null) return 'queued';
      try {
        await sendWipe(connection);
        return 'wiped';
      } catch (error) {
        report(error);
        return 'queued';
      }
    },
    async stop() {
      stopped = true;
      link?.disconnect();
      await Promise.all([
        desktopConnected.setValue(false),
        attemptsItem.setValue(0),
        browser.alarms.clear(BRIDGE_ALARM),
      ]);
    },
  };
}
