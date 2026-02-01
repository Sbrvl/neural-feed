import { addDays, dayKey } from '@neuralfeed/core/time';
import type { Database } from './db';

/** Raw events are kept this many days; rollups are kept for good (D29). */
export const RAW_RETENTION_DAYS = 30;

/**
 * Deletes raw events older than RAW_RETENTION_DAYS: impressions, sessions and visits of earlier
 * days, and items first seen before the cutoff that no remaining impression refers to. Rollups
 * stay. Returns how many records went.
 */
export async function deleteExpiredRawEvents(
  db: Database,
  now: number,
  timeZone: string,
): Promise<number> {
  const firstKept = addDays(dayKey(now, timeZone), -RAW_RETENTION_DAYS);
  const older = IDBKeyRange.upperBound(firstKept, true);
  const tx = db.transaction(['items', 'impressions', 'sessions', 'visits'], 'readwrite');
  let deleted = 0;
  for (const name of ['impressions', 'sessions', 'visits'] as const) {
    const index = tx.objectStore(name).index('byDay');
    for (
      let cursor = await index.openCursor(older);
      cursor !== null;
      cursor = await cursor.continue()
    ) {
      await cursor.delete();
      deleted++;
    }
  }
  const impressions = tx.objectStore('impressions').index('byItem');
  const itemCutoff = IDBKeyRange.upperBound(now - RAW_RETENTION_DAYS * 86_400_000, true);
  const byFirstSeen = tx.objectStore('items').index('byFirstSeen');
  for (
    let cursor = await byFirstSeen.openCursor(itemCutoff);
    cursor !== null;
    cursor = await cursor.continue()
  ) {
    if ((await impressions.count(cursor.value.key)) > 0) continue;
    await cursor.delete();
    deleted++;
  }
  await tx.done;
  return deleted;
}
