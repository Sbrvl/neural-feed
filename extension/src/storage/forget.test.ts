import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import type { Visit } from '@neuralfeed/core/domain';
import { openDatabase, type Database } from './db';
import { deleteAllData, forgetDomain } from './forget';

let db: Database | undefined;
afterEach(() => {
  db?.close();
});

const visit = (id: string, domain: string, day: Visit['day']): Visit => ({
  id,
  domain,
  category: 'social',
  day,
  startedAt: 1,
  endedAt: 2,
  segments: [{ mode: 'scroll', startedAt: 1, endedAt: 2 }],
  source: 'browser',
});

describe('forgetDomain', () => {
  it('deletes only that domain and names its days', async () => {
    db = await openDatabase(`forget-${crypto.randomUUID()}`);
    await Promise.all([
      db.put('visits', visit('a', 'x.com', '2026-12-14')),
      db.put('visits', visit('b', 'x.com', '2026-12-16')),
      db.put('visits', visit('c', 'github.com', '2026-12-14')),
    ]);
    expect(await forgetDomain(db, 'x.com')).toEqual(['2026-12-14', '2026-12-16']);
    expect((await db.getAll('visits')).map((v) => v.id)).toEqual(['c']);
  });
});

describe('deleteAllData', () => {
  it('empties every store', async () => {
    db = await openDatabase(`forget-${crypto.randomUUID()}`);
    await db.put('visits', visit('a', 'x.com', '2026-12-14'));
    await deleteAllData(db);
    expect(await db.count('visits')).toBe(0);
  });
});
