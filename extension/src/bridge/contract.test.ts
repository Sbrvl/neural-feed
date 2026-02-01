import 'fake-indexeddb/auto';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { dayKey } from '@neuralfeed/core/time';
import { createRollupScheduler } from '../background/rollups';
import { rulesItem } from '../focus/store';
import { openDatabase } from '../storage/db';
import { createDesktopBridge, desktopConnected } from './bridge';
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
const RULE = { id: 'r1', domain: 'reddit.com', kind: 'block', enabled: true, createdAt: 1 };

/** Chrome's side of native messaging: frames of a 32-bit native-order length, then JSON. */
function hostPort(host: string, env: Record<string, string>): NativePort {
  const child = spawn(host, ['chrome-extension://contract-test/'], {
    env,
    stdio: ['pipe', 'pipe', 'ignore'],
  });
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
  const sql = (query: string) =>
    execFileSync('sqlite3', [store, query], { encoding: 'utf8' }).trim();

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
    });
    await bridge.start();
    expect(await desktopConnected.getValue()).toBe(true);

    expect(await (await db).count('visits')).toBe(FIXTURE.length);
    expect(sql('SELECT COUNT(*) FROM events WHERE acked_at IS NULL')).toBe('0');
    // An empty app takes the extension's config as revision 1.
    await vi.waitFor(() => {
      expect(sql('SELECT revision FROM browser_config')).toBe('1');
    });

    await rollups.flush();
    await bridge.sync();
    expect(sql(`SELECT scope || ':' || closed FROM rollups WHERE day = '${DAY}'`)).toBe(
      'desktop:0',
    );
    const stored = JSON.parse(sql(`SELECT data FROM rollups WHERE day = '${DAY}'`)) as {
      attendedMs: number;
    };
    expect(stored.attendedMs).toBe(FIXTURE.reduce((sum, e) => sum + e.endedAt - e.startedAt, 0));
    expect(sql(`SELECT COUNT(*) FROM summaries WHERE day = '${DAY}'`)).toBe('1');

    // An edit in the app reaches the extension after the host's next answer.
    const config = JSON.stringify({ settings: {}, siteRules: [RULE], featureBlocks: {} });
    sql(`UPDATE browser_config SET revision = revision + 1, config = '${config}'`);
    await bridge.sync();
    await vi.waitFor(async () => {
      expect(await rulesItem.getValue()).toEqual([RULE]);
    });

    // Delete everything: what this browser sent and the shared config go; the app's events stay.
    expect(await bridge.wipe()).toBe('wiped');
    expect(sql('SELECT (SELECT COUNT(*) FROM rollups) + (SELECT COUNT(*) FROM summaries)')).toBe(
      '0',
    );
    expect(sql('SELECT COUNT(*) FROM browser_config')).toBe('0');
    expect(sql('SELECT COUNT(*) FROM events')).toBe(String(FIXTURE.length));

    await bridge.stop();
    (await db).close();
  });
});
