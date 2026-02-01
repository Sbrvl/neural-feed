import { desktopConnected, desktopWipePending } from '../bridge/status';
import { NUDGE_ALARM_PREFIX } from '../nudges/background';
import type { Database } from '../storage/db';
import { deleteAllData } from '../storage/forget';

export type DesktopWipe = 'wiped' | 'queued' | 'none';

/**
 * Delete everything: the Mac app's copy first (once local storage is gone this browser no longer
 * knows what it sent), then every record, the site rules Chrome enforces, nudge and snooze
 * alarms, and all stored settings. The tracker's registration follows the permissions, not the
 * data, and is reconciled from the fresh settings.
 */
export async function deleteEverything(deps: {
  db: Promise<Database>;
  wipeDesktop(): Promise<DesktopWipe>;
}): Promise<{ desktop: DesktopWipe }> {
  const desktop = await deps.wipeDesktop();
  const connected = await desktopConnected.getValue();
  await deleteAllData(await deps.db);
  const rules = await browser.declarativeNetRequest.getDynamicRules();
  await browser.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: rules.map((rule) => rule.id),
  });
  const alarms = await browser.alarms.getAll();
  await Promise.all(
    alarms
      .filter((alarm) => alarm.name.startsWith(NUDGE_ALARM_PREFIX))
      .map((alarm) => browser.alarms.clear(alarm.name)),
  );
  await browser.storage.session.clear();
  await browser.storage.local.clear();
  // Not user data: the open connection's state, and the wipe still owed to the app.
  await desktopConnected.setValue(connected);
  if (desktop === 'queued') await desktopWipePending.setValue(true);
  return { desktop };
}
