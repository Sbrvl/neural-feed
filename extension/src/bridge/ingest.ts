import {
  DesktopAppEventSchema,
  MAX_CLOCK_SKEW_MS,
  RAW_RETENTION_MS,
  type Visit,
} from '@neuralfeed/core/domain';
import { visitsFromAppEvent } from '@neuralfeed/core/rollup/build';
import { z } from 'zod';
import type { RollupScheduler } from '../background/rollups';
import type { Database } from '../storage/db';

/** Enough of an event to acknowledge it when the rest is invalid. */
const IdOnlySchema = z.object({ id: z.string().min(1).max(64) });

export interface AppEventDeps {
  db: Promise<Database>;
  rollups: Pick<RollupScheduler, 'touched'>;
  now: number;
  timeZone: string;
}

/**
 * Stores desktop app events from the Mac app as `desktop` visits, in one transaction, and marks
 * their days for a rollup rebuild. Returns the ids to acknowledge: every event with an id, stored
 * or refused, since a refused event would only come again. A visit keeps its event's id, so an
 * event delivered twice is stored once.
 */
export async function ingestAppEvents(
  deps: AppEventDeps,
  events: readonly unknown[],
): Promise<string[]> {
  const ids: string[] = [];
  const visits: Visit[] = [];
  let refused = 0;
  for (const raw of events) {
    const parsed = DesktopAppEventSchema.safeParse(raw);
    if (!parsed.success) {
      refused++;
      const id = IdOnlySchema.safeParse(raw);
      if (id.success) ids.push(id.data.id);
      continue;
    }
    const event = parsed.data;
    ids.push(event.id);
    if (
      event.startedAt < deps.now - RAW_RETENTION_MS ||
      event.endedAt > deps.now + MAX_CLOCK_SKEW_MS
    ) {
      refused++;
      continue;
    }
    visits.push(...visitsFromAppEvent(event, deps.timeZone));
  }
  if (refused > 0)
    console.warn(`NeuralFeed refused ${refused} events from the Mac app (invalid or out of range)`);
  if (visits.length > 0) {
    const tx = (await deps.db).transaction('visits', 'readwrite');
    await Promise.all([...visits.map((visit) => tx.store.put(visit)), tx.done]);
    await deps.rollups.touched([...new Set(visits.map((visit) => visit.day))], false);
  }
  return ids;
}
