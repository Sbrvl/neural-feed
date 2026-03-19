import { adapterFor } from '../adapters';
import type { CaptureConfig, ClipSettled } from '../protocol';
import type { ResultsRepository } from '../results';
import type { UploadFailure } from '../queue';
import { SESSION_LIMIT_MS, historyClearedAt, resultsChangedAt, sessionState } from '../session';
import type { SessionError, SessionState, StopReason } from '../session';
import { SettingsError, loadConnection } from '../settings';

/** Browser capabilities the controller needs, injected so the state machine is testable. */
export interface ControllerDeps {
  activeTab(): Promise<{ id?: number; url?: string } | undefined>;
  /** Whether a content script answers in the tab, trying up to `attempts` times. */
  pageAlive(tabId: number, attempts: number): Promise<boolean>;
  hasOriginAccess(serverUrl: string): Promise<boolean>;
  streamIdFor(tabId: number): Promise<string>;
  openRecorder(): Promise<void>;
  closeRecorder(): Promise<void>;
  splitClip(clipId: string): Promise<void>;
  /** `discard` drops the clip in progress instead of uploading it. */
  stopCapture(discard: boolean): Promise<{ pending: number }>;
  showBadge(clipCount: number | null): Promise<void>;
  results: Pick<ResultsRepository, 'add'>;
  newId(): string;
  now(): number;
}

type Recording = Extract<SessionState, { status: 'recording' }>;

export type SessionController = ReturnType<typeof createSessionController>;

export function createSessionController(deps: ControllerDeps) {
  // Every operation reads, awaits, then writes session state, so they run one at a time.
  let queue: Promise<unknown> = Promise.resolve();
  function serial<A extends unknown[], R>(operation: (...args: A) => Promise<R>) {
    return (...args: A): Promise<R> => {
      const run = queue.then(() => operation(...args));
      // The caller receives the rejection; the queue only needs to move on.
      queue = run.catch(() => undefined);
      return run;
    };
  }

  async function recording(): Promise<Recording | undefined> {
    const state = await sessionState.getValue();
    return state.status === 'recording' ? state : undefined;
  }

  async function fail(error: SessionError): Promise<SessionState> {
    const state = await sessionState.getValue();
    const next = { ...state, error };
    await sessionState.setValue(next);
    return next;
  }

  async function start(): Promise<SessionState> {
    const current = await sessionState.getValue();
    if (current.status === 'recording') return current;
    const tab = await deps.activeTab();
    const adapter = tab?.url === undefined ? undefined : adapterFor(tab.url);
    if (tab?.id === undefined || !adapter) {
      return fail({
        message: 'Open Instagram, TikTok or YouTube Shorts in this tab first.',
        fix: 'none',
      });
    }
    if (!(await deps.pageAlive(tab.id, 1))) {
      return fail({
        message: 'Reload this tab so NeuralFeed can follow clip changes.',
        fix: 'reloadTab',
      });
    }
    const problem = await connectionProblem();
    if (problem) return fail(problem);
    let streamId: string;
    try {
      streamId = await deps.streamIdFor(tab.id);
    } catch (error) {
      return fail({
        message: `Chrome did not allow capturing this tab: ${messageOf(error)}`,
        fix: 'none',
      });
    }
    const next: Recording = {
      status: 'recording',
      sessionId: deps.newId(),
      tabId: tab.id,
      platform: adapter.platform,
      startedAt: deps.now(),
      clipId: deps.newId(),
      streamId,
      clipCount: 0,
      error: null,
    };
    await sessionState.setValue(next);
    await deps.showBadge(0);
    try {
      await deps.openRecorder();
    } catch (error) {
      const idle: SessionState = {
        status: 'idle',
        lastSessionId: next.sessionId,
        endReason: 'captureError',
        error: { message: `Could not start the recorder: ${messageOf(error)}`, fix: 'none' },
      };
      await sessionState.setValue(idle);
      await deps.showBadge(null);
      return idle;
    }
    return next;
  }

  async function connectionProblem(): Promise<SessionError | undefined> {
    try {
      const connection = await loadConnection();
      if (connection.mode === 'server' && !(await deps.hasOriginAccess(connection.serverUrl))) {
        return {
          message: 'NeuralFeed needs your permission to reach your server.',
          fix: 'openOptions',
        };
      }
      return undefined;
    } catch (error) {
      if (error instanceof SettingsError) return { message: error.message, fix: 'openOptions' };
      throw error;
    }
  }

  async function stop(reason: StopReason, message?: string): Promise<SessionState> {
    const current = await recording();
    if (!current) return sessionState.getValue();
    // A stop the user asked for ends the session cleanly; other stops keep the reason visible.
    const error: SessionError | null =
      reason === 'captureError'
        ? { message: message ?? 'Tab capture stopped unexpectedly.', fix: 'none' }
        : reason === 'user'
          ? null
          : current.error;
    const next: SessionState = {
      status: 'idle',
      lastSessionId: current.sessionId,
      endReason: reason,
      error,
    };
    await sessionState.setValue(next);
    await deps.showBadge(null);
    await finishCapture(reason === 'leftSupportedSite');
    return next;
  }

  async function finishCapture(discard: boolean): Promise<void> {
    try {
      const { pending } = await deps.stopCapture(discard);
      if (pending === 0) await deps.closeRecorder();
    } catch (error) {
      console.warn(`Recorder did not answer stopCapture, closing it: ${messageOf(error)}`);
      await deps.closeRecorder();
    }
  }

  async function captureConfig(): Promise<CaptureConfig> {
    const current = await recording();
    if (!current) throw new Error('No session is waiting for capture.');
    return {
      streamId: current.streamId,
      sessionId: current.sessionId,
      clipId: current.clipId,
      platform: current.platform,
      startedAt: current.startedAt,
      timeLimitMs: SESSION_LIMIT_MS,
      connection: await loadConnection(),
    };
  }

  async function clipChanged(tabId: number | undefined): Promise<void> {
    const current = await recording();
    if (!current || tabId !== current.tabId) return;
    const clipId = deps.newId();
    await sessionState.setValue({ ...current, clipId });
    await deps.splitClip(clipId);
  }

  async function clipRecorded(sessionId: string): Promise<void> {
    const current = await recording();
    if (!current || current.sessionId !== sessionId) return;
    const clipCount = current.clipCount + 1;
    await sessionState.setValue({ ...current, clipCount });
    await deps.showBadge(clipCount);
  }

  async function analysisResult(settled: ClipSettled): Promise<void> {
    // A clip recorded before the user deleted their history: keep nothing of it.
    if (settled.recordedAt > (await historyClearedAt.getValue())) await record(settled);
    if (!settled.capturing && settled.pending === 0 && !(await recording())) {
      await deps.closeRecorder();
    }
  }

  async function record(settled: ClipSettled): Promise<void> {
    const { outcome } = settled;
    if (outcome.ok) {
      const { source, sessionId, clipId, platform, recordedAt } = settled;
      const result = outcome.result;
      await deps.results.add({ source, sessionId, clipId, platform, recordedAt, result });
      await resultsChangedAt.setValue(deps.now());
      const state = await sessionState.getValue();
      if (state.error) await sessionState.setValue({ ...state, error: null });
    } else {
      await fail(describeFailure(outcome.error));
    }
  }

  async function verifyPage(tabId: number): Promise<void> {
    const current = await recording();
    if (current?.tabId !== tabId) return;
    if (!(await deps.pageAlive(tabId, 3))) await stop('leftSupportedSite');
  }

  async function tabClosed(tabId: number): Promise<void> {
    if ((await recording())?.tabId === tabId) await stop('tabClosed');
  }

  async function pageLeft(tabId: number | undefined): Promise<void> {
    if (tabId !== undefined && (await recording())?.tabId === tabId)
      await stop('leftSupportedSite');
  }

  return {
    start: serial(start),
    stop: serial(stop),
    // Not serialized: queued commands such as clipChanged wait on the recorder, and the recorder
    // waits on this answer, so queueing it behind them would deadlock.
    captureConfig,
    clipChanged: serial(clipChanged),
    clipRecorded: serial(clipRecorded),
    analysisResult: serial(analysisResult),
    verifyPage: serial(verifyPage),
    tabClosed: serial(tabClosed),
    pageLeft: serial(pageLeft),
  };
}

export function describeFailure(failure: UploadFailure): SessionError {
  if (failure.status === 401 || failure.status === 403) {
    return {
      message: 'Your server rejected the API key. Check it in Options.',
      fix: 'openOptions',
    };
  }
  return { message: failure.message, fix: failure.kind === 'network' ? 'openOptions' : 'none' };
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
