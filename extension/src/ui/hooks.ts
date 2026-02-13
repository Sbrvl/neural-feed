import { useEffect, useState } from 'react';
import { relativeToUsual, BASELINE_WINDOW } from '../baseline';
import type { Relative } from '../baseline';
import { openDatabase } from '../db';
import type { StoredClip } from '../db';
import { sendMessage } from '../protocol';
import { ResultsRepository } from '../results';
import { resultsChangedAt, sessionState } from '../session';
import { modeSetting } from '../settings';
import type { SessionState } from '../session';

export function useSessionState(): SessionState | undefined {
  const [state, setState] = useState<SessionState>();
  useEffect(() => {
    void sendMessage('getState').then(setState);
    return sessionState.watch(setState);
  }, []);
  return state;
}

/** Re-renders once per second while `active`, for timers. */
export function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1_000);
    return () => {
      clearInterval(timer);
    };
  }, [active]);
  return now;
}

let repository: Promise<ResultsRepository> | undefined;

export function getRepository(): Promise<ResultsRepository> {
  repository ??= openDatabase().then((db) => new ResultsRepository(db));
  return repository;
}

export interface SessionSummary {
  relative: Relative;
  clips: StoredClip[];
}

export async function summarize(sessionId: string | null): Promise<SessionSummary> {
  const repo = await getRepository();
  const clips = sessionId === null ? [] : await repo.listBySession(sessionId);
  // Compare a session with earlier results from the same source; with none yet, the current mode.
  const source = clips[0]?.source ?? (await modeSetting.getValue());
  const recent = await repo.listRecent(BASELINE_WINDOW, source);
  const shares = (list: StoredClip[]) => list.map((clip) => clip.result.sensory_share);
  return { relative: relativeToUsual(shares(clips), shares(recent)), clips };
}

/** The summary of a session, refreshed whenever a new result is stored. */
export function useSessionSummary(sessionId: string | null): SessionSummary | undefined {
  const [summary, setSummary] = useState<SessionSummary>();
  useEffect(() => {
    let current = true;
    const load = () =>
      void summarize(sessionId).then((next) => {
        if (current) setSummary(next);
      });
    load();
    const unwatch = resultsChangedAt.watch(load);
    return () => {
      current = false;
      unwatch();
    };
  }, [sessionId]);
  return summary;
}
