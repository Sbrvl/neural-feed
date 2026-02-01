import { startTracking } from '../background/ingest-wiring';
import { deleteEverything } from '../background/wipe';
import { fromExtensionPage, onMessage } from '../protocol';
import { registerDesktopBridge } from '../bridge';
import { openDatabase } from '../storage/db';
import { registerFocusTools } from '../focus/background';
import { largestUsage, liveUsage, visitsUsage } from '../focus/usage';
import { registerNudges } from '../nudges/background';
import { chromeNotifier, routedNotifier } from '../nudges/notifier';
import { desktopConnectedItem, loadNudgeSettings } from '../nudges/store';

/** Settings of the removed v2 lens, among them a server API key; dropped on update. */
// shortcut: remove after v3.1, once every install has updated past the lens.
const LENS_SETTINGS = [
  'mode',
  'serverUrl',
  'apiKey',
  'consentAcceptedAt',
  'onboardingDone',
  'historyClearedAt',
];

function openDashboard(path: string): Promise<unknown> {
  return browser.tabs.create({ url: browser.runtime.getURL(`/dashboard.html#${path}`) });
}

export default defineBackground(() => {
  const db = openDatabase();
  const nudges = registerNudges({
    db,
    notifier: routedNotifier({
      chrome: chromeNotifier,
      // Nudges fire on later events, after the bridge below exists.
      native: { show: (nudge) => desktop.notify(nudge) },
      connected: () => desktopConnectedItem.getValue(),
      privacy: async () => (await loadNudgeSettings()).notificationPrivacy,
    }),
    now: () => Date.now(),
    timeZone: () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    newId: () => crypto.randomUUID(),
  });
  const rollups = startTracking(db, nudges);
  registerFocusTools({ usage: largestUsage(liveUsage, visitsUsage(db)) });
  const desktop = registerDesktopBridge({ db, rollups });
  onMessage('deleteEverything', ({ sender }) => {
    if (!fromExtensionPage(sender.url))
      throw new Error('deleteEverything is only for extension pages');
    return deleteEverything({ db, wipeDesktop: () => desktop.wipe() });
  });

  // No popup yet: the toolbar icon opens the dashboard, and a new install lands on its settings,
  // where tracking is switched on.
  browser.action.onClicked.addListener(() => void openDashboard('/'));
  browser.runtime.onInstalled.addListener(({ reason }) => {
    if (reason === 'update') void browser.storage.local.remove(LENS_SETTINGS);
    if (reason === 'install') void openDashboard('/settings');
  });
});
