import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { demoResult } from '../demo/fixtures';
import { historyClearedAt, sessionState } from '../session';
import { createSessionController, describeFailure } from './session-controller';
import type { ControllerDeps } from './session-controller';

const TAB = { id: 7, url: 'https://www.tiktok.com/foryou' };

function setup(overrides: Partial<ControllerDeps> = {}) {
  let ids = 0;
  const deps: ControllerDeps = {
    activeTab: vi.fn(() => Promise.resolve(TAB)),
    pageAlive: vi.fn(() => Promise.resolve(true)),
    hasOriginAccess: vi.fn(() => Promise.resolve(true)),
    streamIdFor: vi.fn(() => Promise.resolve('stream-1')),
    openRecorder: vi.fn(() => Promise.resolve()),
    closeRecorder: vi.fn(() => Promise.resolve()),
    splitClip: vi.fn(() => Promise.resolve()),
    stopCapture: vi.fn(() => Promise.resolve({ pending: 0 })),
    showBadge: vi.fn(() => Promise.resolve()),
    results: { add: vi.fn(() => Promise.resolve()) },
    newId: () => `id-${++ids}`,
    now: () => 1_000,
    ...overrides,
  };
  return { deps, controller: createSessionController(deps) };
}

beforeEach(() => {
  fakeBrowser.reset();
});

describe('session controller', () => {
  it('starts recording the active supported tab', async () => {
    const { deps, controller } = setup();
    const state = await controller.start();
    expect(state).toMatchObject({
      status: 'recording',
      tabId: 7,
      platform: 'tiktok',
      streamId: 'stream-1',
      clipCount: 0,
    });
    expect(deps.openRecorder).toHaveBeenCalled();
    expect(deps.showBadge).toHaveBeenCalledWith(0);
    await expect(controller.captureConfig()).resolves.toMatchObject({
      streamId: 'stream-1',
      connection: { mode: 'demo' },
    });
  });

  it('refuses unsupported tabs and tabs without the content script', async () => {
    const other = setup({
      activeTab: () => Promise.resolve({ id: 1, url: 'https://example.com/' }),
    });
    expect((await other.controller.start()).error?.message).toMatch(/Open Instagram/);
    expect(other.deps.streamIdFor).not.toHaveBeenCalled();

    const stale = setup({ pageAlive: () => Promise.resolve(false) });
    const state = await stale.controller.start();
    expect(state).toMatchObject({ status: 'idle', error: { fix: 'reloadTab' } });
  });

  it('reports a capture refusal instead of throwing', async () => {
    const { controller } = setup({ streamIdFor: () => Promise.reject(new Error('busy tab')) });
    expect((await controller.start()).error?.message).toContain('busy tab');
  });

  it('splits clips only for changes reported by the session tab', async () => {
    const { deps, controller } = setup();
    await controller.start();
    await controller.clipChanged(99);
    expect(deps.splitClip).not.toHaveBeenCalled();
    await controller.clipChanged(7);
    expect(deps.splitClip).toHaveBeenCalledWith('id-3');
  });

  it('counts recorded clips on the badge', async () => {
    const { deps, controller } = setup();
    const started = await controller.start();
    if (started.status !== 'recording') throw new Error('not recording');
    await controller.clipRecorded(started.sessionId);
    await controller.clipRecorded('another-session');
    expect(deps.showBadge).toHaveBeenLastCalledWith(1);
  });

  it('stops when the tab closes or leaves the supported site, and closes an idle recorder', async () => {
    const { deps, controller } = setup();
    await controller.start();
    await controller.tabClosed(8);
    expect((await sessionState.getValue()).status).toBe('recording');
    await controller.tabClosed(7);
    expect(await sessionState.getValue()).toMatchObject({ status: 'idle', endReason: 'tabClosed' });
    expect(deps.showBadge).toHaveBeenLastCalledWith(null);
    expect(deps.closeRecorder).toHaveBeenCalled();

    await controller.start();
    vi.mocked(deps.pageAlive).mockResolvedValue(false);
    await controller.verifyPage(7);
    expect(await sessionState.getValue()).toMatchObject({ endReason: 'leftSupportedSite' });
    expect(deps.stopCapture).toHaveBeenLastCalledWith(true);
  });

  it('leaves the recorder open while it is still finishing the last clip', async () => {
    const { deps, controller } = setup();
    await controller.start();
    await controller.analysisResult({
      source: 'demo',
      sessionId: 'id-1',
      clipId: 'early',
      platform: 'tiktok',
      recordedAt: 1,
      outcome: { ok: true, result: demoResult('early', 0) },
      pending: 0,
      capturing: true,
    });
    expect(deps.closeRecorder).not.toHaveBeenCalled();
  });

  it('answers the recorder while a clip change waits on it', async () => {
    // Like the real recorder: a split waits until the recorder has its capture config.
    const { deps, controller } = setup({
      splitClip: vi.fn(async () => {
        await controller.captureConfig();
      }),
    });
    await controller.start();
    await expect(controller.clipChanged(7)).resolves.toBeUndefined();
    expect(deps.splitClip).toHaveBeenCalled();
  });

  it('runs overlapping starts one after the other', async () => {
    const { deps, controller } = setup();
    await Promise.all([controller.start(), controller.start()]);
    expect(deps.openRecorder).toHaveBeenCalledTimes(1);
  });

  it('starts once when start is sent twice without waiting', async () => {
    const { deps, controller } = setup();
    const [first, second] = await Promise.all([controller.start(), controller.start()]);
    expect(deps.streamIdFor).toHaveBeenCalledTimes(1);
    expect(second).toEqual(first);
  });

  it('rolls back to idle when the recorder cannot open', async () => {
    const { deps, controller } = setup({
      openRecorder: () => Promise.reject(new Error('Only a single offscreen document')),
    });
    const state = await controller.start();
    expect(state).toMatchObject({ status: 'idle', error: { fix: 'none' } });
    expect(await sessionState.getValue()).toEqual(state);
    expect(deps.showBadge).toHaveBeenLastCalledWith(null);
  });

  it('keeps the recorder open while uploads are pending', async () => {
    const { deps, controller } = setup({ stopCapture: () => Promise.resolve({ pending: 2 }) });
    await controller.start();
    await controller.stop('user');
    expect(deps.closeRecorder).not.toHaveBeenCalled();
    await controller.analysisResult({
      source: 'demo',
      sessionId: 'id-1',
      clipId: 'c',
      platform: 'tiktok',
      recordedAt: 1,
      outcome: { ok: true, result: demoResult('c', 0) },
      pending: 0,
      capturing: false,
    });
    expect(deps.results.add).toHaveBeenCalledWith(expect.objectContaining({ clipId: 'c' }));
    expect(deps.closeRecorder).toHaveBeenCalled();
  });

  it('clears an earlier error when the user stops the session', async () => {
    const { controller } = setup();
    await controller.start();
    await controller.analysisResult({
      source: 'server',
      sessionId: 'id-1',
      clipId: 'c',
      platform: 'tiktok',
      recordedAt: 2_000,
      outcome: { ok: false, error: { kind: 'http', status: 401, message: 'Unauthorized' } },
      pending: 0,
      capturing: true,
    });
    expect((await controller.stop('user')).error).toBeNull();
  });

  it('drops a result that arrives after the user deleted their history', async () => {
    const { deps, controller } = setup();
    await historyClearedAt.setValue(500);
    await controller.analysisResult({
      source: 'server',
      sessionId: 's',
      clipId: 'before-delete',
      platform: 'tiktok',
      recordedAt: 400,
      outcome: { ok: true, result: demoResult('before-delete', 0) },
      pending: 0,
      capturing: false,
    });
    expect(deps.results.add).not.toHaveBeenCalled();
    expect(deps.closeRecorder).toHaveBeenCalled();
  });

  it('shows a failed upload with the action that fixes it', async () => {
    const { controller } = setup();
    await controller.analysisResult({
      source: 'demo',
      sessionId: 's',
      clipId: 'c',
      platform: 'tiktok',
      recordedAt: 1,
      outcome: { ok: false, error: { kind: 'http', status: 401, message: 'Unauthorized' } },
      pending: 1,
      capturing: true,
    });
    expect((await sessionState.getValue()).error?.fix).toBe('openOptions');
  });
});

describe('describeFailure', () => {
  it('points network failures at the server settings', () => {
    expect(describeFailure({ kind: 'network', message: 'Could not reach it' })).toEqual({
      message: 'Could not reach it',
      fix: 'openOptions',
    });
    expect(describeFailure({ kind: 'http', status: 413, message: 'Too large' }).fix).toBe('none');
  });
});
