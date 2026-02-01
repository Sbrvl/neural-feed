import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { dayKey } from '@neuralfeed/core/time';
import type { Database } from '../storage/db';
import { liveUsage } from '../focus/usage';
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
const packagedClassifier = {
  classify: vi.fn(() => Promise.resolve({ topic: 'technology' as const, model: 'm1' })),
};
vi.mock('../classifier', () => ({ createPackagedTopicClassifier: () => packagedClassifier }));
vi.mock('./ingest', () => ({
  createIngest: (deps: IngestDeps) => {
    mocks.deps = deps;
    return mocks.ingest;
  },
}));

const { startTracking } = await import('./ingest-wiring');
const nudges = { attended: vi.fn(), rollupsRebuilt: vi.fn() };

beforeEach(() => {
  fakeBrowser.reset();
});

describe('startTracking', () => {
  it('handles ingest messages, watches platforms and schedules retention', async () => {
    startTracking(new Promise<Database>(() => undefined), nudges);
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

  it('starts loading the bundled classifier and rebuilds rollups from raw records', async () => {
    startTracking(new Promise<Database>(() => undefined), nudges);
    const deps = mocks.deps;
    if (deps === undefined) throw new Error('createIngest was not called');
    expect(packagedClassifier.classify).toHaveBeenCalledWith('');
    expect(deps.rollups.touched).toBeTypeOf('function');
    expect(mocks.onMessage.mock.calls.map(([type]) => type as string)).toContain('refreshRollups');
    const now = Date.now();
    const day = dayKey(now, Intl.DateTimeFormat().resolvedOptions().timeZone);
    const spans = [
      { domain: 'x.com', day, startedAt: now - 120_000, endedAt: now, mode: 'scroll' as const },
    ];
    // Attended time reaches the daily limits and the reminders.
    await deps.attended.addAttended('b1', spans, { tabId: 3, documentId: 'd' });
    expect(nudges.attended).toHaveBeenCalledWith(spans, { tabId: 3, documentId: 'd' });
    expect(
      await liveUsage.attendedMinutesToday(
        'x.com',
        now,
        Intl.DateTimeFormat().resolvedOptions().timeZone,
      ),
    ).toBe(2);
    expect(deps.newId()).not.toBe(deps.newId());
    expect(deps.now()).toBeGreaterThan(0);
    expect(deps.timeZone()).toBeTruthy();
  });

  it('logs a retention schedule that failed', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.scheduleRetention.mockRejectedValueOnce(new Error('no alarms'));
    startTracking(new Promise<Database>(() => undefined), nudges);
    await vi.waitFor(() => {
      expect(error).toHaveBeenCalledWith(
        'NeuralFeed could not schedule the retention sweep',
        expect.any(Error),
      );
    });
  });
});
