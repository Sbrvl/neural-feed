import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { createRollupScheduler } from '../background/rollups';
import { openDatabase } from '../storage/db';
import { desktopConnected } from './bridge';
import { FakeHost } from './fake-host';
import { registerDesktopBridge } from '.';
import { HOST_NAME } from './messages';

type PermissionListener = (permissions: chrome.permissions.Permissions) => void;

let granted: boolean;
let added: PermissionListener[];
let removed: PermissionListener[];
let hosts: FakeHost[];

beforeEach(() => {
  fakeBrowser.reset();
  granted = false;
  added = [];
  removed = [];
  hosts = [];
  Object.assign(fakeBrowser.permissions, {
    contains: vi.fn(() => Promise.resolve(granted)),
    onAdded: { addListener: (listener: PermissionListener) => added.push(listener) },
    onRemoved: { addListener: (listener: PermissionListener) => removed.push(listener) },
  });
  Object.assign(fakeBrowser.runtime, {
    getManifest: () => ({ version: '3.0.0' }),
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
