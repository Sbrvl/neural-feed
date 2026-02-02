// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BATCH_FLUSH_MS,
  BATCH_MAX_EVENTS,
  type Batch,
  type ContentEvent,
} from '@neuralfeed/core/domain';
import { createBatcher, MAX_SEND_ATTEMPTS } from './batcher';

const expand = (at: number): ContentEvent => ({
  type: 'page',
  id: `page-${at}`,
  state: 'feed',
  surfaceSource: 'suggested',
  at,
});

let sent: Batch[];
let batchIds = 0;
let batcher: ReturnType<typeof createBatcher>;

beforeEach(() => {
  vi.useFakeTimers({ now: 10_000, toFake: ['setInterval', 'clearInterval', 'Date'] });
  sent = [];
  batcher = createBatcher({
    scope: 'youtube',
    send: (batch) => {
      sent.push(batch);
      return Promise.resolve({ accepted: batch.events.length });
    },
    now: () => Date.now(),
    newId: () => `batch-${++batchIds}`,
    view: window,
  });
});

afterEach(() => {
  batcher.dispose();
  vi.useRealTimers();
});

const setHidden = (hidden: boolean) => {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => (hidden ? 'hidden' : 'visible'),
  });
  document.dispatchEvent(new Event('visibilitychange'));
};

describe('batcher', () => {
  it('flushes every BATCH_FLUSH_MS, and not when empty', () => {
    batcher.push(expand(1));
    vi.advanceTimersByTime(BATCH_FLUSH_MS - 1);
    expect(sent).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(sent).toEqual([
      {
        id: expect.stringMatching(/^batch-/) as string,
        scope: 'youtube',
        sentAt: 10_000 + BATCH_FLUSH_MS,
        events: [expand(1)],
      },
    ]);
    vi.advanceTimersByTime(BATCH_FLUSH_MS);
    expect(sent).toHaveLength(1);
  });

  it('flushes as soon as BATCH_MAX_EVENTS are waiting', () => {
    for (let i = 0; i < BATCH_MAX_EVENTS + 1; i++) batcher.push(expand(i));
    expect(sent.map((batch) => batch.events.length)).toEqual([BATCH_MAX_EVENTS]);
  });

  it('flushes after the hide and pagehide handlers have run', async () => {
    batcher.push(expand(1));
    setHidden(false);
    await Promise.resolve();
    expect(sent).toEqual([]);

    setHidden(true);
    batcher.push(expand(2)); // a tracker's hide handler emitting after the batcher's listener
    await Promise.resolve();
    expect(sent[0]?.events).toEqual([expand(1), expand(2)]);

    batcher.push(expand(3));
    window.dispatchEvent(new Event('pagehide'));
    await Promise.resolve();
    expect(sent[1]?.events).toEqual([expand(3)]);
    // Both are final, so the background rebuilds the day's rollups at once.
    expect(sent.map((batch) => batch.final)).toEqual([true, true]);
    batcher.push(expand(4));
    batcher.flush();
    expect(sent[2]?.final).toBeUndefined();
  });

  it('drops malformed events instead of poisoning the batch', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    batcher.push({ type: 'page', id: '', state: 'feed', surfaceSource: 'suggested', at: 1 });
    batcher.flush();
    expect(sent).toEqual([]);
    expect(warn).toHaveBeenCalledOnce();
  });

  it('resends a failed batch with the same id, then gives up and logs it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const attempts: Batch[] = [];
    const failing = createBatcher({
      scope: 'web',
      send: (batch) => {
        attempts.push(batch);
        return Promise.reject(new Error('no receiver'));
      },
      now: () => 1,
      newId: () => 'once',
      view: window,
    });
    failing.push(expand(1));
    for (let i = 0; i < MAX_SEND_ATTEMPTS + 1; i++) {
      failing.flush();
      await vi.waitFor(() => {
        expect(attempts.length).toBeGreaterThanOrEqual(Math.min(i + 1, MAX_SEND_ATTEMPTS));
      });
    }
    failing.dispose();
    expect(attempts).toHaveLength(MAX_SEND_ATTEMPTS);
    expect(new Set(attempts.map((b) => b.id))).toEqual(new Set(['once']));
    expect(warn).toHaveBeenCalledWith(
      'NeuralFeed dropped 1 events it could not send',
      expect.any(Error),
    );
  });

  it('stops its timer and listeners when disposed', async () => {
    batcher.push(expand(1));
    batcher.dispose();
    expect(sent).toHaveLength(1);
    batcher.push(expand(2));
    vi.advanceTimersByTime(BATCH_FLUSH_MS * 2);
    window.dispatchEvent(new Event('pagehide'));
    await Promise.resolve();
    expect(sent).toHaveLength(1);
  });
});
