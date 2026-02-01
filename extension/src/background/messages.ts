import { onMessage, sendMessage } from '../protocol';
import { sessionState } from '../session';
import { ingest } from './ingest';
import type { SessionController } from './session-controller';

type Sender = Browser.runtime.MessageSender;

const ownExtension = (sender: Sender) => sender.id === browser.runtime.id;

/** Popup, options and the offscreen recorder: pages served from this extension. */
const fromExtensionPage = (sender: Sender) =>
  ownExtension(sender) && sender.url?.startsWith(browser.runtime.getURL('/')) === true;

const fromRecorder = (sender: Sender) =>
  ownExtension(sender) && sender.url === browser.runtime.getURL('/offscreen.html');

/** A content script in the top frame of a tab. */
const fromPage = (sender: Sender) =>
  ownExtension(sender) && sender.tab?.id !== undefined && sender.frameId === 0;

function guard(sender: Sender, allowed: (sender: Sender) => boolean, type: string): void {
  if (!allowed(sender)) throw new Error(`Rejected ${type} from an unexpected sender.`);
}

export function registerMessages(controller: SessionController): void {
  onMessage('startSession', ({ sender }) => {
    guard(sender, fromExtensionPage, 'startSession');
    return controller.start();
  });
  onMessage('stopSession', ({ sender, data }) => {
    guard(sender, fromExtensionPage, 'stopSession');
    return controller.stop(data.reason, data.message);
  });
  onMessage('getState', ({ sender }) => {
    guard(sender, fromExtensionPage, 'getState');
    return sessionState.getValue();
  });
  onMessage('clipChanged', ({ sender }) => {
    guard(sender, fromPage, 'clipChanged');
    return controller.clipChanged(sender.tab?.id);
  });
  onMessage('pageLeft', ({ sender }) => {
    guard(sender, fromPage, 'pageLeft');
    return controller.pageLeft(sender.tab?.id);
  });
  onMessage('captureReady', ({ sender }) => {
    guard(sender, fromRecorder, 'captureReady');
    return controller.captureConfig();
  });
  onMessage('clipRecorded', ({ sender, data }) => {
    guard(sender, fromRecorder, 'clipRecorded');
    return controller.clipRecorded(data.sessionId);
  });
  onMessage('analysisResult', ({ sender, data }) => {
    guard(sender, fromRecorder, 'analysisResult');
    return controller.analysisResult(data);
  });
  onMessage('ingest', ({ sender, data }) => {
    guard(sender, fromPage, 'ingest');
    return ingest(data, sender.url, Date.now());
  });
}

const PING_GAP_MS = 1_000;

export async function pageAlive(tabId: number, attempts: number): Promise<boolean> {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await sendMessage('pagePing', undefined, tabId);
    } catch (error) {
      // No receiver: the content script is missing or still loading.
      if (attempt === attempts) {
        console.warn(`No content script answered in tab ${tabId}: ${String(error)}`);
        return false;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, PING_GAP_MS));
  }
  return false;
}
