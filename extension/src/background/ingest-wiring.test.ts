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
const packagedClassifier = { classify: vi.fn() };
vi.mock('../classifier', () => ({ createPackagedTopicClassifier: () => packagedClassifier }));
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
  it('handles ingest messages and watches platforms, but keeps raw data until rollups exist', async () => {
    startTracking(new Promise<Database>(() => undefined));
    expect(mocks.watchPlatforms).toHaveBeenCalled();
    expect(mocks.scheduleRetention).not.toHaveBeenCalled();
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

  it('uses the bundled classifier, and stands in for rollups until they land', async () => {
    startTracking(new Promise<Database>(() => undefined));
    const deps = mocks.deps;
    if (deps === undefined) throw new Error('createIngest was not called');
    expect(deps.classifier).toBe(packagedClassifier);
    await expect(deps.refreshRollups({} as never, [])).resolves.toBeUndefined();
    expect(deps.newId()).not.toBe(deps.newId());
    expect(deps.now()).toBeGreaterThan(0);
    expect(deps.timeZone()).toBeTruthy();
  });
});
