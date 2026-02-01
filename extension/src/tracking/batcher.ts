import {
  BATCH_FLUSH_MS,
  BATCH_MAX_EVENTS,
  ContentEventSchema,
  type Batch,
  type BatchScope,
  type ContentEvent,
} from '@neuralfeed/core/domain';

/** A batch the background didn't take is sent again with the next flushes, this many times in all. */
export const MAX_SEND_ATTEMPTS = 3;

export interface BatcherDeps {
  scope: BatchScope;
  /** Delivers a batch to the background (the `ingest` message). */
  send(batch: Batch): Promise<unknown>;
  /** Wall-clock time, Date.now(). */
  now(): number;
  newId(): string;
  /** The page's window, for the hide and pagehide flushes. */
  view: Window;
}

export interface Batcher {
  push(event: ContentEvent): void;
  /** Sends everything waiting, in batches of at most BATCH_MAX_EVENTS. */
  flush(): void;
  /** Flushes and removes every timer and listener. */
  dispose(): void;
}

/**
 * Batches events in the content script (D28): every BATCH_FLUSH_MS, at BATCH_MAX_EVENTS, and
 * when the page hides or unloads. The hide flush waits a microtask so the tracker's own hide
 * handler, whatever its registration order, has emitted the page's last events first. A failed
 * batch keeps its id when resent, so the background stores it once.
 */
export function createBatcher(deps: BatcherDeps): Batcher {
  const waiting: ContentEvent[] = [];
  const failed: { batch: Batch; attempts: number }[] = [];

  const send = (batch: Batch, attempts: number) => {
    deps.send(batch).catch((error: unknown) => {
      if (attempts < MAX_SEND_ATTEMPTS) failed.push({ batch, attempts: attempts + 1 });
      else
        console.warn(`NeuralFeed dropped ${batch.events.length} events it could not send`, error);
    });
  };
  const flush = (final = false) => {
    for (const retry of failed.splice(0)) send(retry.batch, retry.attempts);
    while (waiting.length > 0)
      send(
        {
          id: deps.newId(),
          scope: deps.scope,
          sentAt: Math.floor(deps.now()),
          events: waiting.splice(0, BATCH_MAX_EVENTS),
          ...(final && { final: true as const }),
        },
        1,
      );
  };
  // The page hides or closes: the user may open the dashboard next, so rollups are rebuilt now.
  const flushSoon = () => {
    queueMicrotask(() => {
      flush(true);
    });
  };
  const onVisibility = () => {
    if (deps.view.document.visibilityState === 'hidden') flushSoon();
  };

  const timer = setInterval(() => {
    flush();
  }, BATCH_FLUSH_MS);
  deps.view.document.addEventListener('visibilitychange', onVisibility);
  deps.view.addEventListener('pagehide', flushSoon);

  return {
    push(event) {
      // One malformed event would make the background reject the whole batch.
      const parsed = ContentEventSchema.safeParse(event);
      if (!parsed.success) {
        console.warn(`NeuralFeed dropped a malformed ${event.type} event`, parsed.error.issues);
        return;
      }
      waiting.push(parsed.data);
      if (waiting.length >= BATCH_MAX_EVENTS) flush();
    },
    flush,
    dispose() {
      flush(true);
      clearInterval(timer);
      deps.view.document.removeEventListener('visibilitychange', onVisibility);
      deps.view.removeEventListener('pagehide', flushSoon);
    },
  };
}
