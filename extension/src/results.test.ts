import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { DEMO_RESULTS } from './demo/fixtures';
import { openDatabase } from './storage/db';
import type { Database, StoredClip } from './storage/db';
import { ResultsRepository } from './results';
import { historyClearedAt } from './session';

const [result] = DEMO_RESULTS;

function clip(
  clipId: string,
  sessionId: string,
  recordedAt: number,
  source: StoredClip['source'] = 'server',
): StoredClip {
  if (!result) throw new Error('No demo result');
  return {
    clipId,
    source,
    sessionId,
    recordedAt,
    platform: 'tiktok',
    result: { ...result, clip_id: clipId },
  };
}

let repo: ResultsRepository;
let db: Database;

beforeEach(async () => {
  fakeBrowser.reset();
  db = await openDatabase(`test-${crypto.randomUUID()}`);
  repo = new ResultsRepository(db);
  await repo.add(clip('a', 's1', 1));
  await repo.add(clip('c', 's2', 3));
  await repo.add(clip('b', 's1', 2));
});

describe('ResultsRepository', () => {
  it('lists a session in recording order', async () => {
    expect((await repo.listBySession('s1')).map((c) => c.clipId)).toEqual(['a', 'b']);
  });

  it('lists the most recent clips first, up to the limit', async () => {
    expect((await repo.listRecent(2, 'server')).map((c) => c.clipId)).toEqual(['c', 'b']);
  });

  it('keeps demo results out of the server results that set your usual', async () => {
    await repo.add(clip('demo', 'd1', 4, 'demo'));
    expect((await repo.listRecent(10, 'server')).map((c) => c.clipId)).toEqual(['c', 'b', 'a']);
    expect((await repo.listRecent(10, 'demo')).map((c) => c.clipId)).toEqual(['demo']);
  });

  it('lists every clip of every source for export', async () => {
    await repo.add(clip('demo', 'd1', 4, 'demo'));
    expect((await repo.listAll()).map((c) => c.clipId)).toEqual(['a', 'b', 'c', 'demo']);
  });

  it('deletes every result and every recorded video waiting for upload', async () => {
    await db.put('uploads', {
      target: 'https://nf.example.test',
      clipId: 'queued',
      sessionId: 's1',
      platform: 'tiktok',
      recordedAt: 5,
      video: new Blob(['webm']),
      attempts: 0,
      notBefore: 0,
    });
    await repo.deleteAll(1_234);
    expect(await repo.listAll()).toEqual([]);
    expect(await db.getAll('uploads')).toEqual([]);
    expect(await historyClearedAt.getValue()).toBe(1_234);
  });
});
