import { startTracking } from '../background/ingest-wiring';
import { registerDesktopBridge } from '../bridge';
import { openDatabase } from '../storage/db';
import { registerFocusTools } from '../focus/background';
import { largestUsage, liveUsage, visitsUsage } from '../focus/usage';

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
  const rollups = startTracking(db);
  registerFocusTools({ usage: largestUsage(liveUsage, visitsUsage(db)) });
  registerDesktopBridge({ db, rollups });

  browser.runtime.onInstalled.addListener(({ reason }) => {
    if (reason === 'update') void browser.storage.local.remove(LENS_SETTINGS);
  });
});
