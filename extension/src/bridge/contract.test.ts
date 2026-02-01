import 'fake-indexeddb/auto';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { dayKey } from '@neuralfeed/core/time';
import { createRollupScheduler } from '../background/rollups';
import { rulesItem } from '../focus/store';
import { openDatabase } from '../storage/db';
import { createDesktopBridge, desktopConnected } from './bridge';
import { configConflictItem, configSyncItem } from './config';
import type { NativePort } from './connection';

/**
 * The bridge against the real Rust host (desktop/core, bin neuralfeed-native-host), so the two
 * sides can't drift apart. CI builds the host on macOS and sets NEURALFEED_NATIVE_HOST; without
 * it this file is skipped. Needs the sqlite3 command to seed and read the app's store.
 */
const HOST = process.env.NEURALFEED_NATIVE_HOST;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL('../../../desktop/fixtures/desktop-app-events.json', import.meta.url),
    'utf8',
  ),
) as { id: string; appCategory: string; mode: string; startedAt: number; endedAt: number }[];
const TZ = 'UTC';
const NOW = 1_766_150_422_000 + 3_600_000;
const DAY = dayKey(NOW, TZ);
const RULE = {
  id: 'r1',
  domain: 'reddit.com',
  kind: 'block',
  enabled: true,
  createdAt: 1,
} as const;
const OTHER = { id: 'r2', domain: 'x.com', kind: 'block', enabled: true, createdAt: 2 } as const;
const MINE = {
  id: 'r3',
  domain: 'tiktok.com',
  kind: 'block',
  enabled: true,
  createdAt: 3,
} as const;

/** How long each host process lived, spawn to exit, in milliseconds. */
const lifetimes: number[] = [];

/** Chrome's side of native messaging: frames of a 32-bit native-order length, then JSON. */
function hostPort(host: string, env: Record<string, string>): NativePort {
  const child = spawn(host, ['chrome-extension://contract-test/'], {
    env,
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  const spawned = performance.now();
  const messages: ((message: unknown) => void)[] = [];
  const exits: (() => void)[] = [];
  let buffer = Buffer.alloc(0);
  child.stdout.on('data', (data: Buffer) => {
    buffer = Buffer.concat([buffer, data]);
    while (buffer.length >= 4) {
      const length = buffer.readUInt32LE(0);
      if (buffer.length < 4 + length) return;
      const body = buffer.subarray(4, 4 + length).toString('utf8');
      buffer = buffer.subarray(4 + length);
      for (const listener of messages) listener(JSON.parse(body));
    }
  });
  child.on('exit', () => {
    lifetimes.push(performance.now() - spawned);
    for (const listener of exits) listener();
  });
  return {
    postMessage(message) {
      const body = Buffer.from(JSON.stringify(message), 'utf8');
      const header = Buffer.alloc(4);
      header.writeUInt32LE(body.length);
      child.stdin.write(Buffer.concat([header, body]));
    },
    disconnect() {
      child.stdin.end();
    },
    onMessage: { addListener: (listener) => messages.push(listener) },
    onDisconnect: { addListener: (listener) => exits.push(listener) },
  };
}

describe.skipIf(HOST === undefined)('the bridge with the real native host', () => {
  const home = mkdtempSync(join(tmpdir(), 'neuralfeed-contract-'));
  const env = {
    HOME: home,
    XDG_DATA_HOME: join(home, '.local', 'share'),
    PATH: process.env.PATH ?? '',
  };
  const store = join(
    process.platform === 'darwin'
      ? join(home, 'Library', 'Application Support')
      : env.XDG_DATA_HOME,
    'com.neuralfeed.desktop',
    'neuralfeed.sqlite3',
  );
  // On stdin: a query can be larger than the command line allows.
  const sql = (query: string) =>
    execFileSync('sqlite3', [store], { encoding: 'utf8', input: query }).trim();

  beforeAll(() => {
    fakeBrowser.reset();
    // The host creates its store and schema, sees the input end, and exits.
    execFileSync(HOST ?? '', [], { env, input: '', stdio: ['pipe', 'ignore', 'ignore'] });
    for (const e of FIXTURE)
      sql(
        `INSERT INTO events (id, app_category, mode, started_at, ended_at) VALUES ('${e.id}', '${e.appCategory}', '${e.mode}', ${e.startedAt}, ${e.endedAt})`,
      );
  });

  afterAll(() => {
    rmSync(home, { recursive: true, force: true });
  });

  it('pulls, acks, sends rollups and syncs config both ways', { timeout: 30_000 }, async () => {
    const db = openDatabase(`contract-${crypto.randomUUID()}`);
    const rollups = createRollupScheduler({
      db,
      settings: () => Promise.resolve({ timeZone: TZ, bedtimeMinute: 23 * 60 }),
      now: () => NOW,
    });
    const bridge = createDesktopBridge({
      db,
      rollups,
      connect: () => hostPort(HOST ?? '', env),
      lastError: () => undefined,
      hasPermission: () => Promise.resolve(true),
      extensionVersion: '3.0.0',
      now: () => NOW,
      timeZone: () => Promise.resolve(TZ),
      forgetLocal: () => Promise.resolve(),
    });
    // A site visited in Chrome, which reaches the app as a day's site total.
    await (
      await db
    ).put('visits', {
      id: 'browser-visit',
      domain: 'news.example',
      category: 'news',
      day: DAY,
      startedAt: NOW - 600_000,
      endedAt: NOW - 540_000,
      segments: [{ mode: 'deep_read', startedAt: NOW - 600_000, endedAt: NOW - 540_000 }],
      source: 'browser',
    });
    await bridge.start();
    expect(await desktopConnected.getValue()).toBe(true);
    expect(await (await db).count('visits')).toBe(FIXTURE.length + 1);
    expect(sql('SELECT COUNT(*) FROM events WHERE acked_at IS NULL')).toBe('0');
    // An empty app takes the extension's config as revision 1.
    await vi.waitFor(() => {
      expect(sql('SELECT revision FROM browser_config')).toBe('1');
    });

    // Each session ends with the host process: nothing stays running between them.
    await vi.waitFor(() => {
      expect(lifetimes).toHaveLength(1);
    });
    await rollups.flush();
    await bridge.start();
    expect(sql(`SELECT scope || ':' || closed FROM rollups WHERE day = '${DAY}'`)).toBe(
      'desktop:0\nweb:0',
    );
    const stored = JSON.parse(
      sql(`SELECT data FROM rollups WHERE day = '${DAY}' AND scope = 'desktop'`),
    ) as { attendedMs: number };
    expect(stored.attendedMs).toBe(FIXTURE.reduce((sum, e) => sum + e.endedAt - e.startedAt, 0));
    expect(sql(`SELECT COUNT(*) FROM summaries WHERE day = '${DAY}'`)).toBe('1');
    expect(
      sql(
        `SELECT json_extract(data, '$.sites[0].domain') || ':' || json_extract(data, '$.sites[0].msByMode.deep_read') FROM activity WHERE day = '${DAY}'`,
      ),
    ).toBe('news.example:60000');

    // An edit in the app over 1 MB comes in chunks and is applied in the next session.
    const appEdit = (rules: unknown[], settings = {}) => {
      const config = JSON.stringify({ settings, siteRules: rules, featureBlocks: {} });
      sql(`UPDATE browser_config SET revision = revision + 1, config = '${config}'`);
    };
    appEdit([RULE], { note: 'x'.repeat(1_200_000) });
    await bridge.start();
    expect(await rulesItem.getValue()).toEqual([RULE]);
    expect(await configSyncItem.getValue()).toMatchObject({ revision: 2 });

    // A tie: both sides edit revision 2 between sessions. The app's edit lands and the local
    // one goes on top as revision 4.
    appEdit([RULE, OTHER]);
    await rulesItem.setValue([RULE, MINE]);
    await bridge.start();
    const rules = (revision: string) => {
      expect(sql('SELECT revision FROM browser_config')).toBe(revision);
      return (
        JSON.parse(sql('SELECT config FROM browser_config')) as { siteRules: { id: string }[] }
      ).siteRules.map((rule) => rule.id);
    };
    expect(rules('4')).toEqual(['r1', 'r2', 'r3']);
    expect(await rulesItem.getValue()).toEqual([RULE, OTHER, MINE]);
    expect(await configConflictItem.getValue()).toBeNull();

    // The app is reset: a new store with a new id and no config gets the extension's.
    const oldStore = sql("SELECT value FROM meta WHERE key = 'store_id'");
    rmSync(store);
    await bridge.start();
    const newStore = sql("SELECT value FROM meta WHERE key = 'store_id'");
    expect(newStore).not.toBe(oldStore);
    expect(rules('1')).toEqual(['r1', 'r2', 'r3']);
    expect(await configSyncItem.getValue()).toMatchObject({ revision: 1, storeId: newStore });

    // A nudge is queued only while the app runs; otherwise nothing is stored and the caller
    // shows it in Chrome, so it never shows twice.
    const nudge = {
      id: 'n1',
      title: 'Bedtime',
      body: 'Feeds after 23:00',
      route: 'today',
    } as const;
    const shown = await bridge.notify(nudge).then(
      () => true,
      (error: unknown) => {
        expect(String(error)).toMatch(/not running/);
        return false;
      },
    );
    expect(sql('SELECT id, title, body, route FROM notifications')).toBe(
      shown ? 'n1|Bedtime|Feeds after 23:00|today' : '',
    );

    // One host process per session, each gone within seconds.
    await vi.waitFor(() => {
      expect(lifetimes).toHaveLength(6);
    });
    expect(Math.max(...lifetimes)).toBeLessThan(5_000);

    // Delete everything, in a session of its own: what this browser sent and the shared config
    // go, the store takes a new id, and the app's events stay.
    const events = sql('SELECT COUNT(*) FROM events');
    expect(await bridge.wipe()).toBe('wiped');
    expect(
      sql(
        'SELECT (SELECT COUNT(*) FROM rollups) + (SELECT COUNT(*) FROM summaries) + (SELECT COUNT(*) FROM activity)',
      ),
    ).toBe('0');
    // The rest of the session seeds the new store with this browser's config, as revision 1.
    expect(sql('SELECT revision FROM browser_config')).toBe('1');
    expect(sql('SELECT COUNT(*) FROM events')).toBe(events);
    expect(sql("SELECT value FROM meta WHERE key = 'store_id'")).not.toBe(newStore);
    await bridge.stop();
    (await db).close();
  });
});
