import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { createRollupScheduler } from '../background/rollups';
import { openDatabase } from '../storage/db';
import { desktopConnected } from './bridge';
import { FakeHost } from './fake-host';
import { DASHBOARD_PORT, registerDesktopBridge } from '.';
import { HOST_NAME } from './messages';

type PermissionListener = (permissions: chrome.permissions.Permissions) => void;

let granted: boolean;
let added: PermissionListener[];
let removed: PermissionListener[];
let hosts: FakeHost[];
interface DashboardPort {
  name: string;
  onDisconnect: { addListener(listener: () => void): void };
}
let connected: ((port: DashboardPort) => void)[];

beforeEach(() => {
  fakeBrowser.reset();
  granted = false;
  added = [];
  removed = [];
  hosts = [];
  connected = [];
  Object.assign(fakeBrowser.permissions, {
    contains: vi.fn(() => Promise.resolve(granted)),
    onAdded: { addListener: (listener: PermissionListener) => added.push(listener) },
    onRemoved: { addListener: (listener: PermissionListener) => removed.push(listener) },
  });
  Object.assign(fakeBrowser.runtime, {
    getManifest: () => ({ version: '3.0.0' }),
    onStartup: { addListener: vi.fn() },
    onConnect: {
      addListener: (listener: (port: DashboardPort) => void) => connected.push(listener),
    },
    connectNative: vi.fn((name: string) => {
      expect(name).toBe(HOST_NAME);
      const host = new FakeHost();
      hosts.push(host);
      return host;
    }),
  });
});

it('connects once nativeMessaging is granted and disconnects when it is revoked', async () => {
  const db = openDatabase(`index-${crypto.randomUUID()}`);
  const rollups = createRollupScheduler({
    db,
    settings: () => Promise.resolve({ timeZone: 'UTC', bedtimeMinute: 23 * 60 }),
    now: () => Date.now(),
  });
  const bridge = registerDesktopBridge({ db, rollups });
  await bridge.start();
  expect(hosts).toHaveLength(0);

  granted = true;
  for (const listener of added) listener({ permissions: ['nativeMessaging'] });
  await vi.waitFor(async () => {
    expect(await desktopConnected.getValue()).toBe(true);
  });

  granted = false;
  for (const listener of removed) listener({ permissions: ['nativeMessaging'] });
  await vi.waitFor(async () => {
    expect(await desktopConnected.getValue()).toBe(false);
  });
  expect(hosts[0]?.closed).toBe(true);
  expect(hosts).toHaveLength(1);
  (await db).close();
});

it('keeps the connection open while a dashboard port is', async () => {
  granted = true;
  const db = openDatabase(`index-${crypto.randomUUID()}`);
  const rollups = createRollupScheduler({
    db,
    settings: () => Promise.resolve({ timeZone: 'UTC', bedtimeMinute: 23 * 60 }),
    now: () => Date.now(),
  });
  registerDesktopBridge({ db, rollups });
  await vi.waitFor(() => {
    expect(hosts[0]?.closed).toBe(true);
  });
  const disconnected: (() => void)[] = [];
  for (const listener of connected)
    listener({
      name: DASHBOARD_PORT,
      onDisconnect: { addListener: (release) => disconnected.push(release) },
    });
  await vi.waitFor(async () => {
    expect(await desktopConnected.getValue()).toBe(true);
    expect(hosts[1]?.requests.some((r) => r.type === 'pull')).toBe(true);
  });
  expect(hosts[1]?.closed).toBe(false);
  for (const listener of disconnected) listener();
  await vi.waitFor(() => {
    expect(hosts[1]?.closed).toBe(true);
  });
  (await db).close();
});
