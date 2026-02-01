import { createPackagedTopicClassifier } from '../classifier';
import { onMessage } from '../protocol';
import type { Database } from '../storage/db';
import { liveUsage } from '../focus/usage';
import { scheduleRetention } from './alarms';
import { bundledCategories } from './categories';
import { createIngest } from './ingest';
import { createRollupScheduler, watchRollupAlarm } from './rollups';
import { loadTrackingSettings } from './scopes';
import { createGatedClassifier } from './topics';
import { watchPlatforms } from './platforms';

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Wires NeuralFeed 3 tracking into the background: ingest, content-script registration, retention. */
export function startTracking(db: Promise<Database>): void {
  const rollups = createRollupScheduler({
    db,
    settings: async () => ({
      timeZone: timeZone(),
      bedtimeMinute: (await loadTrackingSettings()).bedtimeMinute,
    }),
    now: () => Date.now(),
  });
  const ingest = createIngest({
    db,
    // Starts loading the bundled model now; text is classified in memory and dropped.
    classifier: createGatedClassifier(createPackagedTopicClassifier(), {
      now: () => Date.now(),
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    }),
    categories: bundledCategories,
    rollups,
    // The live totals the focus tools' daily limits read (#27).
    attended: liveUsage,
    newId: () => crypto.randomUUID(),
    now: () => Date.now(),
    timeZone,
  });
  onMessage('ingest', ({ sender, data }) => ingest(data, sender));
  // The dashboard asks before it reads, so it never shows a day missing its latest batches.
  onMessage('refreshRollups', () => rollups.flush());
  watchRollupAlarm(rollups);
  watchPlatforms();
  // Safe now that rollups hold each day: retention deletes only raw events past 30 days.
  scheduleRetention(db, timeZone).catch((error: unknown) => {
    console.error('NeuralFeed could not schedule the retention sweep', error);
  });
}
