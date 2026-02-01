import {
  PLATFORM_ORIGINS,
  PLATFORMS,
  SENSITIVE_CATEGORIES,
  SOURCES,
  type Source,
} from '@neuralfeed/core/constants';
import { chosenForYou } from '@neuralfeed/core/metrics/registry';
import type { DailyRollup, Impression, Platform, Scope } from '@neuralfeed/core/domain';
import { dayKey } from '@neuralfeed/core/time';
import type {
  CreatorTime,
  DataSource,
  DayRange,
  FeedSession,
  PlatformAccess,
  UiSettings,
} from '@neuralfeed/ui';
import { spansFromVisits } from '@neuralfeed/ui/dashboard';
import { DEFAULT_TRACKING_SETTINGS, trackingSettings } from '../background/tracking-item';
import { desktopConnected } from '../bridge/status';
import { sendMessage } from '../protocol';
import type { Database } from '../storage/db';

const systemZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/**
 * The tracking settings for display. Only validated code writes them (scopes.ts); this read
 * skips the schema so the data screens don't load zod, and falls back field by field.
 */
async function readSettings() {
  const stored = await trackingSettings.getValue();
  return { ...DEFAULT_TRACKING_SETTINGS, ...stored };
}
const byDay = (range: DayRange) => IDBKeyRange.bound(range.from, range.to);

/** How often a shown dashboard reads again without any change event. */
export const REFRESH_MS = 60_000;

/** Stored keys whose changes mean the screens should read again. */
const WATCHED_KEYS = ['trackingSettings', 'desktopConnected'];

/** Switched on and granted, off, or switched on with Chrome access removed. */
async function platformAccess(
  on: Readonly<Record<Platform, boolean>>,
): Promise<Record<Platform, PlatformAccess>> {
  const entries = await Promise.all(
    PLATFORMS.map(async (p): Promise<[Platform, PlatformAccess]> => {
      if (!on[p]) return [p, 'off'];
      const granted = await browser.permissions.contains({ origins: [...PLATFORM_ORIGINS[p]] });
      return [p, granted ? 'on' : 'needs-permission'];
    }),
  );
  return Object.fromEntries(entries) as Record<Platform, PlatformAccess>;
}

/** Core's chosen-for-you share over one session's impressions. */
function chosenShare(impressions: readonly Impression[]): number | null {
  const ms = Object.fromEntries(SOURCES.map((s) => [s, 0])) as Record<Source, number>;
  for (const i of impressions) ms[i.source] += i.attendedMs;
  return chosenForYou(ms);
}

/**
 * The dashboard's DataSource over the extension's IndexedDB. Before reading the current day it
 * asks the background to rebuild stale rollups, so today never misses its latest batches.
 */
export function indexedDbSource(db: Promise<Database>, now = () => Date.now()): DataSource {
  const timeZone = async () => (await readSettings()).timeZone ?? systemZone();
  const refresh = () => sendMessage('refreshRollups', undefined);

  const getRollups = async (range: DayRange, scope: Scope | 'all') => {
    const tz = await timeZone();
    // Stored rollups are still worth showing if the rebuild fails; the next refresh retries it.
    if (range.to >= dayKey(now(), tz))
      await refresh().catch((error: unknown) => {
        console.warn('NeuralFeed showed stored rollups: the rebuild failed', error);
      });
    const all = await (await db).getAllFromIndex('daily', 'byDay', byDay(range));
    return scope === 'all' ? all : all.filter((r) => r.scope === scope);
  };

  const getSpans = async (range: DayRange) =>
    spansFromVisits(await (await db).getAllFromIndex('visits', 'byDay', byDay(range)));

  return {
    getRollups,
    getSpans,

    async getTodayLive() {
      const at = now();
      const day = dayKey(at, await timeZone());
      const range = { from: day, to: day };
      const [rollups, spans] = await Promise.all([getRollups(range, 'all'), getSpans(range)]);
      return { day, now: at, rollups, spans: spans.get(day) ?? [] };
    },

    async getSettings(): Promise<UiSettings> {
      const [settings, connected, first] = await Promise.all([
        readSettings(),
        desktopConnected.getValue(),
        db.then((d) => d.transaction('daily').store.openCursor()),
      ]);
      const firstRollup: DailyRollup | undefined = first?.value;
      return {
        timeZone: settings.timeZone ?? systemZone(),
        bedtimeMinute: settings.bedtimeMinute,
        theme: 'system',
        firstDay: firstRollup?.day ?? null,
        coverage: connected ? 'mac' : 'browser',
        platforms: await platformAccess(settings.platforms),
        excludedDomains: settings.excludedDomains,
        excludedCategories: SENSITIVE_CATEGORIES.filter((c) =>
          settings.excludedSensitive.includes(c),
        ),
      };
    },

    async getSessions(range) {
      const d = await db;
      const tx = d.transaction(['sessions', 'impressions']);
      const [sessions, impressions] = await Promise.all([
        tx.objectStore('sessions').index('byDay').getAll(byDay(range)),
        tx.objectStore('impressions').index('byDay').getAll(byDay(range)),
      ]);
      const bySession = new Map<string, Impression[]>();
      for (const i of impressions)
        bySession.set(i.sessionId, [...(bySession.get(i.sessionId) ?? []), i]);
      return sessions.map((s): FeedSession => ({
        id: s.id,
        platform: s.platform,
        day: s.day,
        startedAt: s.startedAt,
        endedAt: s.endedAt,
        attendedMs: s.attendedMs,
        posts: s.impressions,
        chosenShare: chosenShare(bySession.get(s.id) ?? []),
        ...(s.intention ? { intention: s.intention } : {}),
      }));
    },

    async getCreators(range, limit, platform) {
      const d = await db;
      const tx = d.transaction(['impressions', 'items']);
      const all = await tx.objectStore('impressions').index('byDay').getAll(byDay(range));
      const impressions = platform ? all.filter((i) => i.platform === platform) : all;
      const keys = [...new Set(impressions.map((i) => i.itemKey))];
      // One transaction queues every read without a round trip each.
      const items = await Promise.all(keys.map((k) => tx.objectStore('items').get(k)));
      const authorOf = new Map(items.flatMap((it) => (it?.author ? [[it.key, it.author]] : [])));
      const totals = new Map<string, CreatorTime>();
      for (const i of impressions) {
        const handle = authorOf.get(i.itemKey);
        if (!handle) continue;
        const key = `${i.platform}:${handle}`;
        const row = totals.get(key) ?? { handle, platform: i.platform, ms: 0 };
        row.ms += i.attendedMs;
        totals.set(key, row);
      }
      const ranked = [...totals.values()].sort((a, b) => b.ms - a.ms);
      return {
        top: ranked.slice(0, limit),
        others: Math.max(0, ranked.length - limit),
        totalMs: ranked.reduce((a, c) => a + c.ms, 0),
      };
    },

    subscribe(onChange) {
      // Settings or the companion changed, or the scheduler rebuilt a day (at most every 30 s
      // while batches arrive); the tab came back; or a minute passed while it is shown, which
      // also rolls Today over at 04:00.
      const listener = (changes: Record<string, unknown>, area: string) => {
        if (area === 'local' && WATCHED_KEYS.some((k) => k in changes)) onChange();
        if (area === 'session' && 'rollupsBuiltAt' in changes) onChange();
      };
      const visible = () => {
        if (document.visibilityState === 'visible') onChange();
      };
      const tick = setInterval(visible, REFRESH_MS);
      browser.storage.onChanged.addListener(listener);
      document.addEventListener('visibilitychange', visible);
      return () => {
        clearInterval(tick);
        browser.storage.onChanged.removeListener(listener);
        document.removeEventListener('visibilitychange', visible);
      };
    },
  };
}
