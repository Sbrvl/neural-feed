import { deleteExpiredRawEvents } from '../storage/retention';
import type { Database } from '../storage/db';

export const RETENTION_ALARM = 'neuralfeed-retention';
const RETENTION_PERIOD_MINUTES = 24 * 60;

/** Runs the retention sweep once a day, and once shortly after the worker first starts. */
export async function scheduleRetention(
  db: Promise<Database>,
  timeZone: () => string,
): Promise<void> {
  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name !== RETENTION_ALARM) return;
    db.then((database) => deleteExpiredRawEvents(database, Date.now(), timeZone())).catch(
      (error: unknown) => {
        console.error('NeuralFeed could not delete expired raw events', error);
      },
    );
  });
  if ((await browser.alarms.get(RETENTION_ALARM)) === undefined)
    await browser.alarms.create(RETENTION_ALARM, {
      delayInMinutes: 1,
      periodInMinutes: RETENTION_PERIOD_MINUTES,
    });
}
