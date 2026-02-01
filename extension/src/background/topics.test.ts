import { describe, expect, it, vi } from 'vitest';
import type { TopicClassifier } from './ingest';
import {
  createGatedClassifier,
  LOAD_RETRY_MAX_MS,
  LOAD_RETRY_MS,
  ModelUnavailable,
  MODEL_WAIT_MS,
} from './topics';

const result = { topic: 'technology' as const, model: 'm1' };

function setup(classify: TopicClassifier['classify']) {
  let now = 0;
  const sleeps: { ms: number; resolve: () => void }[] = [];
  const inner = { classify: vi.fn(classify) };
  const gate = createGatedClassifier(inner, {
    now: () => now,
    sleep: (ms) => new Promise((resolve) => sleeps.push({ ms, resolve })),
  });
  return { inner, gate, sleeps, setNow: (at: number) => (now = at) };
}

describe('createGatedClassifier', () => {
  it('starts loading at once and classifies once the model is ready', async () => {
    const { inner, gate } = setup(() => Promise.resolve(result));
    expect(inner.classify).toHaveBeenCalledWith('');
    await expect(gate.classify('text')).resolves.toEqual(result);
  });

  it('waits a bounded time for a slow load, then gives up on that text only', async () => {
    let finish: () => void = () => undefined;
    const loaded = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const { gate, sleeps } = setup((text) =>
      text === '' ? loaded.then(() => result) : Promise.resolve(result),
    );
    const waiting = gate.classify('first');
    await Promise.resolve();
    expect(sleeps.map((s) => s.ms)).toEqual([MODEL_WAIT_MS]);
    sleeps[0]?.resolve();
    await expect(waiting).rejects.toThrow(ModelUnavailable);
    finish();
    await loaded;
    await expect(gate.classify('second')).resolves.toEqual(result);
  });

  it('fails fast after a failed load and retries with backoff, never per text', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { inner, gate, setNow } = setup(() => Promise.reject(new Error('offline')));
    await expect(gate.classify('a')).rejects.toThrow(ModelUnavailable);
    await Promise.all(
      ['b', 'c', 'd'].map((t) => expect(gate.classify(t)).rejects.toThrow(ModelUnavailable)),
    );
    expect(inner.classify).toHaveBeenCalledTimes(1);
    setNow(LOAD_RETRY_MS);
    await expect(gate.classify('e')).rejects.toThrow(ModelUnavailable);
    expect(inner.classify).toHaveBeenCalledTimes(2);
    setNow(LOAD_RETRY_MS * 2);
    await expect(gate.classify('f')).rejects.toThrow(ModelUnavailable);
    expect(inner.classify).toHaveBeenCalledTimes(2);
    setNow(LOAD_RETRY_MS + LOAD_RETRY_MAX_MS);
    await expect(gate.classify('g')).rejects.toThrow(ModelUnavailable);
    expect(inner.classify).toHaveBeenCalledTimes(3);
  });
});
