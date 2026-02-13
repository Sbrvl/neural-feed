import { adapterForHost } from '../adapters';
import { onMessage, sendMessage } from '../protocol';

const LEAVE_CHECK_MS = 1_000;

function report(type: 'clipChanged' | 'pageLeft'): void {
  sendMessage(type).catch((error: unknown) => {
    console.warn(`NeuralFeed could not report ${type}`, error);
  });
}

export default defineContentScript({
  matches: [
    'https://www.instagram.com/*',
    'https://www.tiktok.com/*',
    // YouTube moves into Shorts without a page load, so the script runs on every page and the
    // adapter decides which pages show clips.
    'https://www.youtube.com/*',
  ],
  runAt: 'document_idle',
  main(ctx) {
    const adapter = adapterForHost(location.hostname);
    if (!adapter) return;

    onMessage('pagePing', () => adapter.matches(location.href));
    ctx.onInvalidated(
      adapter.observe(() => {
        if (adapter.matches(location.href)) report('clipChanged');
      }),
    );

    // The sites move between pages without a page load; tell the background once when the tab
    // leaves the pages that show clips, so the session stops.
    let onSupportedPage = adapter.matches(location.href);
    ctx.setInterval(() => {
      const supported = adapter.matches(location.href);
      if (onSupportedPage && !supported) report('pageLeft');
      onSupportedPage = supported;
    }, LEAVE_CHECK_MS);
  },
});
