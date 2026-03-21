import { BatchSchema } from '../core/domain';

/**
 * Validates a batch from a content script, which is untrusted input. Throws a ZodError on a bad
 * batch, which the messaging layer returns to the sender. Writing the events to IndexedDB lands
 * with the tracking work (PR C of NeuralFeed 3).
 */
export function ingest(data: unknown): { accepted: number } {
  return { accepted: BatchSchema.parse(data).events.length };
}
