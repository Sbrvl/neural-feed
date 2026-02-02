import type { DayKey } from '@neuralfeed/core/time';
import type { Database } from './db';

/**
 * Deletes every visit recorded on `domain` and returns the feed days they were on, whose rollups
 * must be rebuilt. Feed records stay: a platform is turned off in Settings, not excluded here.
 */
export async function forgetDomain(db: Database, domain: string): Promise<DayKey[]> {
  const tx = db.transaction('visits', 'readwrite');
  const index = tx.store.index('byDomainDay');
  const days = new Set<DayKey>();
  // Every day for the domain: day keys sort between the empty string and the highest code unit.
  const range = IDBKeyRange.bound([domain, ''], [domain, '\uffff']);
  for (let cursor = await index.openCursor(range); cursor; cursor = await cursor.continue()) {
    days.add(cursor.value.day);
    await cursor.delete();
  }
  await tx.done;
  return [...days].sort();
}

/** Empties every store: raw records, rollups and the batch log. */
export async function deleteAllData(db: Database): Promise<void> {
  const names = [...db.objectStoreNames];
  const tx = db.transaction(names, 'readwrite');
  await Promise.all([...names.map((name) => tx.objectStore(name).clear()), tx.done]);
}
