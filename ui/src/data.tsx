import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Category, DailyRollup, Intention, Platform, Scope } from '@neuralfeed/core/domain';
import type { DayKey } from '@neuralfeed/core/time';
import type { SiteTime } from './dashboard/model';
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
  /** Epoch ms. */
  now: number;
  /** One rollup per scope with data today. */
  rollups: readonly DailyRollup[];
  spans: readonly DaySpan[];
}

/** Whether a platform is read: switched on and granted, off, or on with access removed. */
export type PlatformAccess = 'on' | 'off' | 'needs-permission';

/** What the screens need from the user's settings. */
export interface UiSettings {
  timeZone: string;
  /** Local minute bedtime starts (23:00 is 1380). */
  bedtimeMinute: number;
  theme: ThemePreference;
  /** The first feed day with data, which drives the first-week states; null before any. */
  firstDay: DayKey | null;
  /** The extension counts Chrome; the Mac app, or the extension with it connected, every app. */
  coverage: 'browser' | 'mac';
  platforms: Readonly<Record<Platform, PlatformAccess>>;
  excludedDomains: readonly string[];
  excludedCategories: readonly Category[];
}

/** One continuous run in one feed (gaps under SESSION_GAP_MS), with what it showed. */
export interface FeedSession {
  id: string;
  platform: Platform;
  day: DayKey;
  startedAt: number;
  endedAt: number;
  attendedMs: number;
  posts: number;
  /** Share of its posts' time that was suggested or sponsored; null without posts. */
  chosenShare: number | null;
  intention?: Intention;
}

/** Time with one creator's posts; handles are raw records, kept 30 days. */
export interface CreatorTime {
  handle: string;
  platform: Platform;
  ms: number;
}

export interface Creators {
  top: readonly CreatorTime[];
  /** How many other creators shared the rest. */
  others: number;
  /** Feed time with a known creator, the denominator of the top share. */
  totalMs: number;
}

/**
 * Where the screens read from, so the same UI runs in the extension (IndexedDB) and the Mac app
 * (Tauri commands over SQLite) (D44). Implementations return closed days as stored and make sure
 * the current day is fresh before answering.
 */
export interface DataSource {
  getRollups(range: DayRange, scope: Scope | 'all'): Promise<DailyRollup[]>;
  /**
   * Time per site and app in the range, when the host has totals the spans don't hold (the Mac
   * app gets Chrome's per site); otherwise the screens sum getSpans.
   */
  getSiteTimes?(range: DayRange): Promise<SiteTime[]>;
  /** Each day's stretches in one mode, for the day and week strips. Days with none are absent. */
  getSpans(range: DayRange): Promise<ReadonlyMap<DayKey, readonly DaySpan[]>>;
  getTodayLive(): Promise<TodayLive>;
  getSettings(): Promise<UiSettings>;
  /** Feed sessions that started in the range, raw records (kept 30 days). */
  getSessions(range: DayRange): Promise<FeedSession[]>;
  /** The creators with the most time in the range, from raw records (kept 30 days). */
  getCreators(range: DayRange, limit: number, platform?: Platform): Promise<Creators>;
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
): DataState<T> & { retry: () => void; reload: () => void } {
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
  // Reads again behind the shown data, after the screen itself changed what is stored.
  const reload = useCallback(() => {
    setAttempt((n) => n + 1);
  }, []);
  return { ...(state.key === key ? state.value : { status: 'loading' }), retry, reload };
}
