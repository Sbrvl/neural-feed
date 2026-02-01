import { platformForHost } from '../core/hosts';
import { onMessage, sendMessage } from '../protocol';
import { createAttentionTracker } from '../tracking/attention-tracker';
import { createBatcher } from '../tracking/batcher';
import { unlistedCategories } from '../tracking/domains';
import { matchesPattern } from '../tracking/match-pattern';
import { adapterForHost, PLATFORM_ADAPTERS } from '../tracking/platform-adapters';

// Registered at runtime by the background for granted sites only (D23, D35); no manifest matches.
// A grant applies from the next page load; a removal stops the tracker on open pages at once.
export default defineContentScript({
  registration: 'runtime',
  runAt: 'document_idle',
  main(ctx) {
    const adapter = adapterForHost(PLATFORM_ADAPTERS, location.hostname);
    const newId = () => crypto.randomUUID();
    const batcher = createBatcher({
      scope: adapter?.platform ?? platformForHost(location.hostname) ?? 'web',
      send: (batch) => sendMessage('ingest', batch),
      now: () => Date.now(),
      newId,
      view: window,
    });
    const tracker = createAttentionTracker({
      adapter,
      document,
      emit: (event) => {
        batcher.push(event);
      },
      now: () => Date.now(),
      elapsed: () => performance.now(),
      newId,
      categories: unlistedCategories,
    });
    tracker.start();
    const stop = () => {
      tracker.stop();
      batcher.dispose();
    };
    ctx.onInvalidated(stop);
    onMessage('trackingRevoked', ({ data }) => {
      if (data.origins.some((origin) => matchesPattern(location.href, origin))) stop();
    });
  },
});
