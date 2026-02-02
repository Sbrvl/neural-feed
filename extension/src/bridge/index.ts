import { loadTrackingSettings } from '../background/scopes';
import type { RollupScheduler } from '../background/rollups';
import type { Database } from '../storage/db';
import { BRIDGE_ALARM, createDesktopBridge, type DesktopBridge } from './bridge';
import { HOST_NAME } from './messages';

const PERMISSION = 'nativeMessaging';

/**
 * Connects to the Mac app whenever the optional nativeMessaging permission is granted: now, on
 * the retry alarm, and when the permission is added. Revoking it closes the connection.
 */
export function registerDesktopBridge(deps: {
  db: Promise<Database>;
  rollups: RollupScheduler;
}): DesktopBridge {
  const bridge = createDesktopBridge({
    ...deps,
    connect: () => browser.runtime.connectNative(HOST_NAME),
    lastError: () => browser.runtime.lastError?.message,
    hasPermission: () => browser.permissions.contains({ permissions: [PERMISSION] }),
    extensionVersion: browser.runtime.getManifest().version,
    now: () => Date.now(),
    timeZone: async () =>
      (await loadTrackingSettings()).timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
  browser.permissions.onAdded.addListener(({ permissions }) => {
    if (permissions?.includes(PERMISSION)) void bridge.start();
  });
  browser.permissions.onRemoved.addListener(({ permissions }) => {
    if (permissions?.includes(PERMISSION)) void bridge.stop();
  });
  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === BRIDGE_ALARM) void bridge.start();
  });
  void bridge.start();
  return bridge;
}
