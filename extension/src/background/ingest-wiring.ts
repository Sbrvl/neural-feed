import { createPackagedTopicClassifier } from '../classifier';
import { onMessage } from '../protocol';
import { DomainSchema } from '@neuralfeed/core/domain';
import type { Database } from '../storage/db';
import { deleteAllData, forgetDomain } from '../storage/forget';
import { liveUsage } from '../focus/usage';
import type { NudgeHooks } from '../nudges/background';
import { scheduleRetention } from './alarms';
import { bundledCategories } from './categories';
import { createIngest } from './ingest';
import { createRollupScheduler, watchRollupAlarm, type RollupScheduler } from './rollups';
import { loadTrackingSettings, syncTimeZone } from './scopes';
import { createGatedClassifier } from './topics';
import { watchPlatforms } from './platforms';

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/**
 * Wires NeuralFeed 3 tracking into the background: ingest, content-script registration, retention.
 * Returns the rollup scheduler, which the desktop bridge feeds and reads.
 */
export function startTracking(
  db: Promise<Database>,
  nudges: Pick<NudgeHooks, 'attended' | 'rollupsRebuilt'>,
): RollupScheduler {
  const rollups = createRollupScheduler({
    db,
    settings: async () => {
      const settings = await loadTrackingSettings();
      // The zone the days were stored in, so a rebuild cuts hours and bedtime the same way.
      return { timeZone: settings.timeZone ?? timeZone(), bedtimeMinute: settings.bedtimeMinute };
    },
    now: () => Date.now(),
    rebuilt: (days) => {
      nudges.rollupsRebuilt(days);
    },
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
    attended: {
      async addAttended(batchId, spans, source) {
        await liveUsage.addAttended(batchId, spans);
        nudges.attended(spans, source);
      },
    },
    newId: () => crypto.randomUUID(),
    now: () => Date.now(),
    timeZone,
  });
  onMessage('ingest', ({ sender, data }) => ingest(data, sender));
  // The dashboard asks before it reads, so it never shows a day missing its latest batches.
  onMessage('refreshRollups', () => rollups.flush());
  // Only the extension's own pages may delete data; content scripts run inside web pages.
  const fromDashboard = (url: string | undefined) =>
    url !== undefined && url.startsWith(browser.runtime.getURL('/'));
  onMessage('forgetDomain', async ({ sender, data }) => {
    if (!fromDashboard(sender.url)) throw new Error('forgetDomain is only for extension pages');
    const domain = DomainSchema.parse(data);
    await rollups.touched(await forgetDomain(await db, domain), true);
    await rollups.flush();
  });
  onMessage('deleteEverything', async ({ sender }) => {
    if (!fromDashboard(sender.url)) throw new Error('deleteEverything is only for extension pages');
    await deleteAllData(await db);
  });
  watchRollupAlarm(rollups);
  watchPlatforms();
  syncTimeZone(timeZone()).catch((error: unknown) => {
    console.error('NeuralFeed could not record its time zone', error);
  });
  // Safe now that rollups hold each day: retention deletes only raw events past 30 days.
  scheduleRetention(db, timeZone).catch((error: unknown) => {
    console.error('NeuralFeed could not schedule the retention sweep', error);
  });
  return rollups;
}
