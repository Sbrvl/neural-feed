import { useCallback, useEffect, useRef, useState } from 'react';
import type { WxtStorageItem } from '@wxt-dev/storage';
import { openDatabase } from '../db';
import { sendMessage } from '../protocol';
import { ResultsRepository } from '../results';
import { resultsChangedAt, sessionState } from '../session';
import type { SessionState } from '../session';

export function useSessionState(): SessionState | undefined {
  const [state, setState] = useState<SessionState>();
  useEffect(() => {
    void sendMessage('getState').then(setState);
    return sessionState.watch(setState);
  }, []);
  return state;
}

/** The current value of a storage item, kept in sync with changes from any page. */
export function useStored<T>(item: WxtStorageItem<T, Record<string, unknown>>): T | undefined {
  const [value, setValue] = useState<T>();
  useEffect(() => {
    void item.getValue().then(setValue);
    return item.watch(setValue);
  }, [item]);
  return value;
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

export type Loadable<T> =
  { status: 'loading' } | { status: 'ready'; value: T } | { status: 'error'; message: string };

/**
 * Reads stored results and reads them again whenever a new result is stored. `key` names
 * what `read` depends on.
 */
export function useResults<T>(
  read: (repo: ResultsRepository) => Promise<T>,
  key: string,
): [Loadable<T>, () => void] {
  const [loaded, setLoaded] = useState<Loadable<T>>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const latestRead = useRef(read);
  useEffect(() => {
    latestRead.current = read;
  });
  useEffect(() => {
    let current = true;
    const load = () => {
      getRepository()
        .then((repo) => latestRead.current(repo))
        .then(
          (value) => {
            if (current) setLoaded({ status: 'ready', value });
          },
          (error: unknown) => {
            if (current) setLoaded({ status: 'error', message: String(error) });
          },
        );
    };
    load();
    const unwatch = resultsChangedAt.watch(load);
    return () => {
      current = false;
      unwatch();
    };
  }, [key, attempt]);
  const retry = useCallback(() => {
    setLoaded({ status: 'loading' });
    setAttempt((n) => n + 1);
  }, []);
  return [loaded, retry];
}
