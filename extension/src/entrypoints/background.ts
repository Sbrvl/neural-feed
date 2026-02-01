import { startTracking } from '../background/ingest-wiring';
import { deleteEverything } from '../background/wipe';
import { fromExtensionPage, onMessage } from '../protocol';
import { registerDesktopBridge } from '../bridge';
import { openDatabase } from '../storage/db';
import { registerFocusTools } from '../focus/background';
import { largestUsage, liveUsage, visitsUsage } from '../focus/usage';
import { registerNudges } from '../nudges/background';
import { chromeNotifier, nativeNotifierStub, routedNotifier } from '../nudges/notifier';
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

export default defineBackground(() => {
  const db = openDatabase();
  const nudges = registerNudges({
    db,
    notifier: routedNotifier({
      chrome: chromeNotifier,
      native: nativeNotifierStub,
      connected: () => desktopConnectedItem.getValue(),
      privacy: async () => (await loadNudgeSettings()).notificationPrivacy,
    }),
    now: () => Date.now(),
    timeZone: () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    newId: () => crypto.randomUUID(),
  });
  const rollups = startTracking(db, nudges);
  registerFocusTools({ usage: largestUsage(liveUsage, visitsUsage(db)) });
  const bridge = registerDesktopBridge({ db, rollups });
  onMessage('deleteEverything', ({ sender }) => {
    if (!fromExtensionPage(sender.url))
      throw new Error('deleteEverything is only for extension pages');
    return deleteEverything({ db, wipeDesktop: () => bridge.wipe() });
  });

  browser.runtime.onInstalled.addListener(({ reason }) => {
    if (reason === 'update') void browser.storage.local.remove(LENS_SETTINGS);
  });
});
