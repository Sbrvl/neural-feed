import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { DEMO_RESULTS } from './demo/fixtures';
import { openDatabase } from './db';
import type { StoredClip } from './db';
import { ResultsRepository } from './results';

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

beforeEach(async () => {
  repo = new ResultsRepository(await openDatabase(`test-${crypto.randomUUID()}`));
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

  it('deletes everything', async () => {
    await repo.deleteAll();
    expect(await repo.listRecent(10, 'server')).toEqual([]);
  });
});
