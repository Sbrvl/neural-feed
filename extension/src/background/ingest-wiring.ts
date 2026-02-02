import { createPackagedTopicClassifier } from '../classifier';
import { onMessage } from '../protocol';
import type { Database } from '../storage/db';
import type { RollupRefresher } from '../storage/repo';
import { bundledCategories } from './categories';
import { createIngest } from './ingest';
import { watchPlatforms } from './platforms';

/**
 * Until the rollup maths lands in core (#26), raw events are stored and rollups wait for a
 * rebuild. Retention (scheduleRetention in ./alarms) is wired together with it: deleting raw
 * events before rollups hold them would lose the data for good.
 */
const rollupsPending: RollupRefresher = () => Promise.resolve();

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Wires NeuralFeed 3 tracking into the background: ingest and content-script registration. */
export function startTracking(db: Promise<Database>): void {
  const ingest = createIngest({
    db,
    // Loads the bundled model on the first text; text is classified in memory and dropped.
    classifier: createPackagedTopicClassifier(),
    categories: bundledCategories,
    refreshRollups: rollupsPending,
    newId: () => crypto.randomUUID(),
    now: () => Date.now(),
    timeZone,
  });
  onMessage('ingest', ({ sender, data }) => ingest(data, sender));
  watchPlatforms();
}
