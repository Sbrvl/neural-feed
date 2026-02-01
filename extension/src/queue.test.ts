import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './api/client';
import type { AnalysisResult } from './api/schema';
import { openDatabase } from './storage/db';
import type { PendingUpload } from './storage/db';
import { demoResult } from './demo/fixtures';
import { UploadQueue, backoffDelay, idbUploadStore } from './queue';
import type { UploadOutcome, UploadStore } from './queue';

function memoryStore(): UploadStore {
  const items = new Map<string, PendingUpload>();
  return {
    all: () => Promise.resolve([...items.values()]),
    put: (upload) => {
      items.set(upload.clipId, upload);
      return Promise.resolve();
    },
    remove: (clipId) => {
      items.delete(clipId);
      return Promise.resolve();
    },
  };
}

const clip = (clipId: string, recordedAt = 0) => ({
  target: 'demo',
  clipId,
  recordedAt,
  sessionId: 's1',
  platform: 'youtube' as const,
  video: new Blob(['x']),
});

type Settled = { clipId: string; outcome: UploadOutcome; pending: number };

function setup(analyze: (upload: PendingUpload) => Promise<AnalysisResult>, store = memoryStore()) {
  const settled: Settled[] = [];
  const queue = new UploadQueue({
    store,
    analyze: vi.fn(analyze),
    onSettled: (upload, outcome, pending) =>
      settled.push({ clipId: upload.clipId, outcome, pending }),
    random: () => 1,
  });
  return { queue, settled, store };
}

const ok = (upload: PendingUpload) => Promise.resolve(demoResult(upload.clipId, 0));
const unavailable = (retryAfterMs?: number) => new ApiError('http', 'busy', 503, retryAfterMs);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('backoffDelay', () => {
  const opts = { baseDelayMs: 1_000, maxDelayMs: 8_000, random: () => 1 };

  it('doubles per attempt up to the cap, scaled by jitter', () => {
    expect([0, 1, 2, 3, 4].map((n) => backoffDelay(n, undefined, opts))).toEqual([
      1_000, 2_000, 4_000, 8_000, 8_000,
    ]);
    expect(backoffDelay(3, undefined, { ...opts, random: () => 0.25 })).toBe(2_000);
  });

  it('uses Retry-After when the server sends it, within the cap', () => {
    expect(backoffDelay(0, 3_000, opts)).toBe(3_000);
    expect(backoffDelay(0, 3_600_000, opts)).toBe(8_000);
  });
});

describe('UploadQueue', () => {
  it('uploads and settles a clip', async () => {
    const { queue, settled } = setup(ok);
    await queue.enqueue(clip('a'));
    await queue.drain();
    await vi.waitFor(() => {
      expect(settled).toHaveLength(1);
    });
    expect(settled[0]).toMatchObject({ clipId: 'a', outcome: { ok: true }, pending: 0 });
  });

  it('retries a 503 after Retry-After, then succeeds', async () => {
    const analyze = vi
      .fn<(u: PendingUpload) => Promise<AnalysisResult>>()
      .mockRejectedValueOnce(unavailable(5_000))
      .mockImplementation(ok);
    const { queue, settled } = setup(analyze);
    await queue.enqueue(clip('a'));
    await queue.drain();
    expect(settled).toEqual([]);

    await vi.advanceTimersByTimeAsync(4_999);
    expect(analyze).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await vi.waitFor(() => {
      expect(settled).toHaveLength(1);
    });
    expect(analyze).toHaveBeenCalledTimes(2);
  });

  it('keeps retrying network errors for ten minutes, then gives up', async () => {
    const analyze = vi.fn(() => Promise.reject(new ApiError('network', 'offline')));
    const { queue, settled } = setup(analyze);
    await queue.enqueue(clip('a'));
    await vi.advanceTimersByTimeAsync(9 * 60_000);
    expect(settled).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(3 * 60_000);
    await vi.waitFor(() => {
      expect(settled).toHaveLength(1);
    });
    expect(analyze.mock.calls.length).toBeGreaterThan(5);
    expect(settled[0]?.outcome).toEqual({
      ok: false,
      error: { kind: 'network', message: 'offline', status: undefined },
    });
  });

  it('keeps a clip through a two-minute outage and uploads it when the server is back', async () => {
    const outageEnds = Date.now() + 2 * 60_000;
    const analyze = vi.fn((upload: PendingUpload) =>
      Date.now() < outageEnds ? Promise.reject(new ApiError('network', 'offline')) : ok(upload),
    );
    const { queue, settled } = setup(analyze);
    await queue.enqueue(clip('a'));
    await vi.advanceTimersByTimeAsync(4 * 60_000);
    await vi.waitFor(() => {
      expect(settled).toHaveLength(1);
    });
    expect(settled[0]?.outcome.ok).toBe(true);
  });

  it('drops clips whose window ran out while nothing was uploading, without sending them', async () => {
    const store = memoryStore();
    const queuedAt = Date.now();
    await store.put({ ...clip('stale', queuedAt), attempts: 1, notBefore: queuedAt, queuedAt });
    vi.setSystemTime(queuedAt + 11 * 60_000);
    const analyze = vi.fn(ok);
    const { queue, settled } = setup(analyze, store);
    await queue.drain();
    await vi.waitFor(() => {
      expect(settled).toHaveLength(1);
    });
    expect(analyze).not.toHaveBeenCalled();
    expect(settled[0]?.outcome).toMatchObject({ ok: false, error: { kind: 'dropped' } });
    expect(await store.all()).toEqual([]);
  });

  it('never retries other 4xx answers', async () => {
    const analyze = vi.fn(() => Promise.reject(new ApiError('http', 'Too long', 413)));
    const { queue, settled } = setup(analyze);
    await queue.enqueue(clip('a'));
    await queue.drain();
    await vi.waitFor(() => {
      expect(settled).toHaveLength(1);
    });
    expect(analyze).toHaveBeenCalledTimes(1);
    expect(settled[0]?.outcome).toMatchObject({ ok: false, error: { status: 413 } });
  });

  it('drops the oldest waiting clip when full, never the one uploading', async () => {
    let release: () => void = () => undefined;
    const analyze = vi.fn(
      (upload: PendingUpload) =>
        new Promise<AnalysisResult>((resolve) => {
          release = () => {
            resolve(demoResult(upload.clipId, 0));
          };
        }),
    );
    const { queue, settled } = setup(analyze);
    for (let n = 0; n < 7; n++) await queue.enqueue(clip(`c${n}`, n));
    await vi.waitFor(() => {
      expect(settled.length).toBeGreaterThanOrEqual(2);
    });
    expect(settled.map((s) => [s.clipId, s.outcome.ok])).toEqual([
      ['c1', false],
      ['c2', false],
    ]);
    expect(await queue.size()).toBe(5);
    release();
  });

  it('resumes uploads persisted by an earlier recorder', async () => {
    const store = idbUploadStore(await openDatabase(`queue-${crypto.randomUUID()}`));
    const first = setup(() => Promise.reject(unavailable(60_000)), store);
    await first.queue.enqueue(clip('left-over'));
    await first.queue.drain();
    vi.clearAllTimers();

    vi.setSystemTime(Date.now() + 60_000);
    const second = setup(ok, store);
    await second.queue.drain();
    await vi.waitFor(() => {
      expect(second.settled).toHaveLength(1);
    });
    expect(second.settled[0]).toMatchObject({ clipId: 'left-over', outcome: { ok: true } });
  });
});
