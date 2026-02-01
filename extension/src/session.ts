import { storage } from '@wxt-dev/storage';
import type { Platform } from './adapters';

/** Sessions stop by themselves after this long. */
export const SESSION_LIMIT_MS = 20 * 60_000;

export type StopReason =
  'user' | 'timeLimit' | 'leftSupportedSite' | 'tabClosed' | 'captureEnded' | 'captureError';

/** The single action the UI offers to resolve an error. */
export type ErrorFix = 'openOptions' | 'reloadTab' | 'none';

export interface SessionError {
  message: string;
  fix: ErrorFix;
}

export type SessionState =
  | {
      status: 'idle';
      lastSessionId: string | null;
      endReason: StopReason | null;
      error: SessionError | null;
    }
  | {
      status: 'recording';
      sessionId: string;
      tabId: number;
      platform: Platform;
      startedAt: number;
      clipId: string;
      streamId: string;
      clipCount: number;
      error: SessionError | null;
    };

export const IDLE: SessionState = {
  status: 'idle',
  lastSessionId: null,
  endReason: null,
  error: null,
};

/** Survives service-worker restarts; cleared when the browser closes. */
export const sessionState = storage.defineItem<SessionState>('session:state', { fallback: IDLE });

/**
 * When the user last deleted their history. Results of clips recorded before it, still in
 * flight at the time, are dropped instead of stored.
 */
export const historyClearedAt = storage.defineItem<number>('local:historyClearedAt', {
  fallback: 0,
});

/** Bumped whenever a result is stored, so open pages know to re-read IndexedDB. */
export const resultsChangedAt = storage.defineItem<number>('session:resultsChangedAt', {
  fallback: 0,
});
