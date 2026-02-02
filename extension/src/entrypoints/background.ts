import { startTracking } from '../background/ingest-wiring';
import { closeRecorder, openRecorder } from '../background/recorder-document';
import { showBadge } from '../background/badge';
import { pageAlive, registerMessages } from '../background/messages';
import { createSessionController } from '../background/session-controller';
import { openDatabase } from '../storage/db';
import { sendMessage } from '../protocol';
import { ResultsRepository } from '../results';
import { sessionState } from '../session';
import { originPattern } from '../settings';
import { registerFocusTools } from '../focus/background';
import { largestUsage, liveUsage, visitsUsage } from '../focus/usage';

export default defineBackground(() => {
  const results = openDatabase().then((db) => new ResultsRepository(db));
  const controller = createSessionController({
    activeTab: async () => (await browser.tabs.query({ active: true, lastFocusedWindow: true }))[0],
    pageAlive,
    hasOriginAccess: (serverUrl) =>
      browser.permissions.contains({ origins: [originPattern(serverUrl)] }),
    streamIdFor: (tabId) => browser.tabCapture.getMediaStreamId({ targetTabId: tabId }),
    openRecorder,
    closeRecorder,
    splitClip: (clipId) => sendMessage('splitClip', { clipId }),
    stopCapture: (discard) => sendMessage('stopCapture', { discard }),
    showBadge,
    results: { add: async (clip) => (await results).add(clip) },
    newId: () => crypto.randomUUID(),
    now: () => Date.now(),
  });

  registerMessages(controller);
  startTracking(openDatabase());
  registerFocusTools({ usage: largestUsage(liveUsage, visitsUsage(openDatabase())) });

  browser.tabs.onRemoved.addListener((tabId) => void controller.tabClosed(tabId));
  browser.tabs.onUpdated.addListener((tabId, change) => {
    if (change.status === 'complete') void controller.verifyPage(tabId);
  });

  browser.commands.onCommand.addListener((command) => {
    if (command === 'open-dashboard')
      void browser.tabs.create({ url: browser.runtime.getURL('/dashboard.html') });
    if (command !== 'toggle-session') return;
    void sessionState
      .getValue()
      .then((state) =>
        state.status === 'recording' ? controller.stop('user') : controller.start(),
      );
  });

  browser.runtime.onInstalled.addListener(({ reason }) => {
    if (reason === 'install')
      void browser.tabs.create({ url: browser.runtime.getURL('/onboarding.html') });
  });
});
