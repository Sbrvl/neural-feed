import { loadTrackingSettings } from '../background/scopes';
import { deleteEverything } from '../background/wipe';
import type { RollupScheduler } from '../background/rollups';
import type { Database } from '../storage/db';
import { BRIDGE_ALARM, createDesktopBridge, type DesktopBridge } from './bridge';
import { HOST_NAME } from './messages';

const PERMISSION = 'nativeMessaging';
/** The name of the port the dashboard opens: the connection stays open while it is. */
export const DASHBOARD_PORT = 'neuralfeed-dashboard';

/**
 * Syncs with the Mac app in short sessions while the optional nativeMessaging permission is
 * granted: on the session alarm, on browser startup, when the permission is added, after local
 * edits and rebuilt rollups, and for as long as a dashboard port is open. Revoking the
 * permission closes the connection and stops the sessions.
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
    forgetLocal: async () => {
      // The app asked, so there is no copy there to wipe from here.
      await deleteEverything({ db: deps.db, wipeDesktop: () => Promise.resolve('none') });
    },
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
  browser.runtime.onStartup.addListener(() => void bridge.start());
  browser.runtime.onConnect.addListener((port) => {
    if (port.name !== DASHBOARD_PORT) return;
    port.onDisconnect.addListener(bridge.hold());
  });
  // A worker woken for anything else starts no session, unless none is planned (first run).
  void browser.alarms.get(BRIDGE_ALARM).then((alarm) => {
    if (alarm === undefined) return bridge.start();
  });
  return bridge;
}
