import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { DailyRollup, Scope } from '@neuralfeed/core/domain';
import type { Goal } from '@neuralfeed/core/goals';
import type { DayKey } from '@neuralfeed/core/time';
import type { DaySpan } from './modes';
import type { ThemePreference } from './theme';

/** Feed days from `from` to `to`, both included. */
export interface DayRange {
  from: DayKey;
  to: DayKey;
}

/** The current feed day as it stands, recomputed by the host before it answers. */
export interface TodayLive {
  day: DayKey;
  /** Minutes after the 04:00 rollover. */
  now: number;
  /** One rollup per scope with data today. */
  rollups: readonly DailyRollup[];
  spans: readonly DaySpan[];
}

/** What the screens need from the user's settings. */
export interface UiSettings {
  timeZone: string;
  /** Local minute bedtime starts (23:00 is 1380). */
  bedtimeMinute: number;
  goals: readonly Goal[];
  theme: ThemePreference;
}

/**
 * Where the screens read from, so the same UI runs in the extension (IndexedDB) and the Mac app
 * (Tauri commands over SQLite) (D44). Implementations return closed days as stored and make sure
 * the current day is fresh before answering.
 */
export interface DataSource {
  getRollups(range: DayRange, scope: Scope | 'all'): Promise<DailyRollup[]>;
  /** Each day's stretches in one mode, for the day and week strips. Days with none are absent. */
  getSpans(range: DayRange): Promise<ReadonlyMap<DayKey, readonly DaySpan[]>>;
  getTodayLive(): Promise<TodayLive>;
  getSettings(): Promise<UiSettings>;
  /** Calls back when stored data or settings change; returns the unsubscribe. */
  subscribe(onChange: () => void): () => void;
}

const SourceContext = createContext<DataSource | null>(null);

export function DataSourceProvider({
  source,
  children,
}: {
  source: DataSource;
  children: ReactNode;
}) {
  return <SourceContext.Provider value={source}>{children}</SourceContext.Provider>;
}

export function useDataSource(): DataSource {
  const source = useContext(SourceContext);
  if (!source) throw new Error('useDataSource needs a DataSourceProvider above it');
  return source;
}

export type DataState<T> =
  { status: 'loading' } | { status: 'ready'; data: T } | { status: 'error'; error: Error };

/**
 * Loads with the source, again when `key` changes and whenever the source reports a change.
 * A reload of the same key keeps showing the last data until the new data arrives, so screens
 * never flash; a new key shows loading until its own data arrives.
 */
export function useData<T>(
  key: string,
  load: (source: DataSource) => Promise<T>,
): DataState<T> & { retry: () => void } {
  const source = useDataSource();
  // Tagged with the key it was loaded for, so one key's data never shows under another key.
  const [state, setState] = useState<{ key: string; value: DataState<T> }>({
    key,
    value: { status: 'loading' },
  });
  const [attempt, setAttempt] = useState(0);
  const loader = useRef(load);
  useEffect(() => {
    loader.current = load;
  });
  useEffect(() => {
    let latest = 0;
    let live = true;
    const run = () => {
      const ticket = ++latest;
      loader
        .current(source)
        .then((data) => {
          if (live && ticket === latest) setState({ key, value: { status: 'ready', data } });
        })
        .catch((cause: unknown) => {
          if (!live || ticket !== latest) return;
          const error = cause instanceof Error ? cause : new Error(String(cause));
          console.error('NeuralFeed could not load', key, error);
          setState({ key, value: { status: 'error', error } });
        });
    };
    run();
    const unsubscribe = source.subscribe(run);
    return () => {
      live = false;
      unsubscribe();
    };
  }, [source, key, attempt]);
  const retry = useCallback(() => {
    setState({ key, value: { status: 'loading' } });
    setAttempt((n) => n + 1);
  }, [key]);
  return { ...(state.key === key ? state.value : { status: 'loading' }), retry };
}
