import { UNCLASSIFIED } from '../core/taxonomy';
import { onMessage } from '../protocol';
import type { Database } from '../storage/db';
import type { RollupRefresher } from '../storage/repo';
import { scheduleRetention } from './alarms';
import { createIngest, type TopicClassifier } from './ingest';
import { watchPlatforms } from './platforms';

/** Until the classifier lands (D26), every text is unclassified. */
const unclassified: TopicClassifier = {
  classify: () => Promise.resolve({ topic: UNCLASSIFIED, model: 'none' }),
};

/** Until the rollup maths lands in core, raw events are stored and rollups wait for a rebuild. */
const rollupsPending: RollupRefresher = () => Promise.resolve();

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Wires NeuralFeed 3 tracking into the background: ingest, content-script registration, retention. */
export function startTracking(db: Promise<Database>): void {
  const ingest = createIngest({
    db,
    classifier: unclassified,
    // The categories module (#24) is wired here once it lands; until then web visits aren't stored.
    categories: null,
    refreshRollups: rollupsPending,
    newId: () => crypto.randomUUID(),
    now: () => Date.now(),
    timeZone,
  });
  onMessage('ingest', ({ sender, data }) => ingest(data, sender));
  watchPlatforms();
  scheduleRetention(db, timeZone).catch((error: unknown) => {
    console.error('NeuralFeed could not schedule the retention sweep', error);
  });
}
