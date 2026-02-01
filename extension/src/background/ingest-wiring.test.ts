import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { Database } from '../storage/db';
import type { IngestDeps } from './ingest';

const mocks = vi.hoisted(() => ({
  onMessage: vi.fn(),
  watchPlatforms: vi.fn(),
  scheduleRetention: vi.fn(() => Promise.resolve()),
  ingest: vi.fn(() => Promise.resolve({ accepted: 1 })),
  deps: undefined as IngestDeps | undefined,
}));
vi.mock('../protocol', () => ({ onMessage: mocks.onMessage }));
vi.mock('./platforms', () => ({ watchPlatforms: mocks.watchPlatforms }));
vi.mock('./alarms', () => ({ scheduleRetention: mocks.scheduleRetention }));
vi.mock('./ingest', () => ({
  createIngest: (deps: IngestDeps) => {
    mocks.deps = deps;
    return mocks.ingest;
  },
}));

const { startTracking } = await import('./ingest-wiring');

beforeEach(() => {
  fakeBrowser.reset();
});

describe('startTracking', () => {
  it('handles ingest messages, watches platforms and schedules retention', async () => {
    startTracking(new Promise<Database>(() => undefined));
    expect(mocks.watchPlatforms).toHaveBeenCalled();
    expect(mocks.scheduleRetention).toHaveBeenCalled();
    const [type, handler] = mocks.onMessage.mock.calls[0] as [
      string,
      (message: { sender: unknown; data: unknown }) => Promise<unknown>,
    ];
    expect(type).toBe('ingest');
    await expect(handler({ sender: { id: 'x' }, data: { id: 'b' } })).resolves.toEqual({
      accepted: 1,
    });
    expect(mocks.ingest).toHaveBeenCalledWith({ id: 'b' }, { id: 'x' });
  });

  it('stands in for the classifier and rollups until they land', async () => {
    startTracking(new Promise<Database>(() => undefined));
    const deps = mocks.deps;
    if (deps === undefined) throw new Error('createIngest was not called');
    await expect(deps.classifier.classify('text')).resolves.toEqual({
      topic: 'unclassified',
      model: 'none',
    });
    await expect(deps.refreshRollups({} as never, [])).resolves.toBeUndefined();
    expect(deps.newId()).not.toBe(deps.newId());
    expect(deps.now()).toBeGreaterThan(0);
    expect(deps.timeZone()).toBeTruthy();
  });

  it('logs a retention schedule that failed', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.scheduleRetention.mockRejectedValueOnce(new Error('no alarms'));
    startTracking(new Promise<Database>(() => undefined));
    await vi.waitFor(() => {
      expect(error).toHaveBeenCalledWith(
        'NeuralFeed could not schedule the retention sweep',
        expect.any(Error),
      );
    });
  });
});
