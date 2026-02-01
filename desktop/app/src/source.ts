import { listen } from '@tauri-apps/api/event';
import {
  DEFAULT_BEDTIME_MINUTE,
  PLATFORM_DOMAINS,
  PLATFORMS,
  SENSITIVE_CATEGORIES,
} from '@neuralfeed/core/constants';
import type { DailyRollup, DesktopAppEvent, Platform, Scope, Visit } from '@neuralfeed/core/domain';
import { mergeTotals } from '@neuralfeed/core/rollup/merge';
import { addDays, dayKey, dayStart, type DayKey } from '@neuralfeed/core/time';
import type {
  CreatorTime,
  DataSource,
  DayRange,
  FeedSession,
  PlatformAccess,
  UiSettings,
} from '@neuralfeed/ui';
import { siteTotals, spansFromVisits, type SiteRow } from '@neuralfeed/ui/dashboard';
import { api, type History, type RecordedSpan, type SharedSettings } from './api';

/** How often a shown window reads again without a change event, as the open span grows. */
export const REFRESH_MS = 60_000;
/** The event the app emits when the recorder, the extension or a setting writes. */
export const CHANGED = 'changed';

const systemZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** The rollup builder pulls in the schemas, so it loads only once a day needs building. */
const builder = () => import('@neuralfeed/core/rollup/build');

/** Every app span of the range as desktop visits, split at each 04:00 rollover. */
async function visitsOf(events: readonly DesktopAppEvent[], timeZone: string): Promise<Visit[]> {
  if (events.length === 0) return [];
  const { visitsFromAppEvent } = await builder();
  return events.flatMap((event) => visitsFromAppEvent(event, timeZone));
}

const inRange = (day: DayKey, range: DayRange) => day >= range.from && day <= range.to;

/**
 * The day rollups of every scope, with app time the extension has not counted yet added to its
 * `desktop` scope. A span the extension acknowledged is already inside its rollups, so only
 * the others and the open span are built here: browser and app time are each counted once.
 */
export async function mergeHistory(
  history: History,
  range: DayRange,
  settings: { timeZone: string; bedtimeMinute: number },
): Promise<DailyRollup[]> {
  const stored = history.rollups.map((r) => r.data).filter((r) => inRange(r.day, range));
  const pending = history.spans.filter((s) => !s.acked);
  const visits = (
    await visitsOf(history.open ? [...pending, history.open] : pending, settings.timeZone)
  ).filter((v) => inRange(v.day, range));
  if (visits.length === 0) return stored;
  const { buildDailyRollups } = await builder();
  const days = [...new Set(visits.map((v) => v.day))];
  const built = days.flatMap((day) =>
    buildDailyRollups(day, { impressions: [], items: new Map(), sessions: [], visits }, settings),
  );
  const key = (r: DailyRollup) => `${r.day} ${r.scope}`;
  const merged = new Map(stored.map((r) => [key(r), r]));
  for (const extra of built) {
    const base = merged.get(key(extra));
    merged.set(key(extra), base ? { ...base, ...mergeTotals(base, extra) } : extra);
  }
  return [...merged.values()].sort((a, b) => key(a).localeCompare(key(b)));
}

/**
 * Time per site and app from `from` to `to` (ms): the app's spans by app, and Chrome's time
 * per domain as the extension sent it. Browsers are never recorded as apps, so browser time is
 * counted once. A domain or sensitive category excluded since it was sent is left out.
 */
export function siteRows(
  history: History,
  from: number,
  to: number,
  shared: SharedSettings,
): SiteRow[] {
  const spans: RecordedSpan[] = history.open ? [...history.spans, history.open] : history.spans;
  const apps = spans.flatMap((s): SiteRow[] => {
    const ms = Math.min(to, s.endedAt) - Math.max(from, s.startedAt);
    if (ms <= 0) return [];
    // Spans recorded before the app was kept go by their category, as before.
    const site = s.app?.name ?? s.appCategory;
    return [
      {
        site,
        mode: s.mode,
        ms,
        category: s.appCategory,
        ...(s.app ? { bundleId: s.app.bundleId } : {}),
      },
    ];
  });
  const excluded = new Set<string>([
    ...(shared.excludedDomains ?? []),
    ...(shared.excludedSensitive ?? []),
  ]);
  const sites = history.activity.flatMap((day) =>
    day.sites
      .filter((s) => !excluded.has(s.domain) && !excluded.has(s.category))
      .flatMap((s) =>
        Object.entries(s.msByMode).map(([mode, ms]): SiteRow => ({
          site: s.domain,
          mode: mode as SiteRow['mode'],
          ms,
          category: s.category,
        })),
      ),
  );
  return [...apps, ...sites];
}

/** Creators with the most feed time in the rollups, by the hashed id the rollups keep. */
export function topCreators(
  history: History,
  limit: number,
  platform?: Platform,
): { top: CreatorTime[]; others: number; totalMs: number } {
  const isPlatform = (scope: string): scope is Platform =>
    (PLATFORMS as readonly string[]).includes(scope);
  const totals = new Map<string, CreatorTime>();
  for (const { scope, data } of history.rollups) {
    if (!isPlatform(scope) || (platform !== undefined && scope !== platform)) continue;
    for (const [handle, ms] of Object.entries(data.creatorMs)) {
      const key = `${scope}:${handle}`;
      const row = totals.get(key) ?? { handle, platform: scope, ms: 0 };
      row.ms += ms;
      totals.set(key, row);
    }
  }
  const ranked = [...totals.values()].sort((a, b) => b.ms - a.ms);
  return {
    top: ranked.slice(0, limit),
    others: Math.max(0, ranked.length - limit),
    totalMs: ranked.reduce((a, c) => a + c.ms, 0),
  };
}

/**
 * The screens' DataSource over the app's store: the extension's rollups for every scope merged
 * with the app's own spans, today live with the span still open.
 */
export function tauriSource(now = () => Date.now()): DataSource {
  const settingsNow = async () => {
    const [view, config] = await Promise.all([api.getSettings(), api.browserConfig()]);
    return { view, shared: config?.settings ?? {} };
  };
  const rollupSettings = async () => ({
    timeZone: systemZone(),
    bedtimeMinute: (await settingsNow()).shared.bedtimeMinute ?? DEFAULT_BEDTIME_MINUTE,
  });
  const historyOf = (range: DayRange, timeZone: string) =>
    api.history(
      range.from,
      range.to,
      dayStart(range.from, timeZone),
      dayStart(addDays(range.to, 1), timeZone),
    );
  const spansOf = async (history: History, range: DayRange, timeZone: string) => {
    const events = history.open ? [...history.spans, history.open] : history.spans;
    const visits = (await visitsOf(events, timeZone)).filter((v) => inRange(v.day, range));
    return spansFromVisits(visits);
  };

  return {
    async getRollups(range, scope: Scope | 'all') {
      const settings = await rollupSettings();
      const all = await mergeHistory(await historyOf(range, settings.timeZone), range, settings);
      return scope === 'all' ? all : all.filter((r) => r.scope === scope);
    },

    async getSpans(range) {
      const timeZone = systemZone();
      return spansOf(await historyOf(range, timeZone), range, timeZone);
    },

    async getSiteTimes(range) {
      const timeZone = systemZone();
      const [history, { shared }] = await Promise.all([historyOf(range, timeZone), settingsNow()]);
      const from = dayStart(range.from, timeZone);
      const to = dayStart(addDays(range.to, 1), timeZone);
      return siteTotals(siteRows(history, from, to, shared));
    },

    async getTodayLive() {
      const settings = await rollupSettings();
      const day = dayKey(now(), settings.timeZone);
      const range = { from: day, to: day };
      const history = await historyOf(range, settings.timeZone);
      const [rollups, spans] = await Promise.all([
        mergeHistory(history, range, settings),
        spansOf(history, range, settings.timeZone),
      ]);
      return { day, now: history.now, rollups, spans: spans.get(day) ?? [] };
    },

    async getSettings(): Promise<UiSettings> {
      const { view, shared } = await settingsNow();
      const timeZone = systemZone();
      const firstEventDay = view.firstEventAt === null ? null : dayKey(view.firstEventAt, timeZone);
      const firsts = [view.firstRollupDay, firstEventDay].filter((d): d is DayKey => d !== null);
      const platforms = Object.fromEntries(
        PLATFORMS.map((p): [string, PlatformAccess] => [p, view.scopes.includes(p) ? 'on' : 'off']),
      ) as UiSettings['platforms'];
      return {
        timeZone,
        bedtimeMinute: shared.bedtimeMinute ?? DEFAULT_BEDTIME_MINUTE,
        theme: 'system',
        firstDay: firsts.sort()[0] ?? null,
        coverage: 'mac',
        platforms,
        excludedDomains: shared.excludedDomains ?? [],
        excludedCategories: SENSITIVE_CATEGORIES.filter((c) =>
          (shared.excludedSensitive ?? []).includes(c),
        ),
      };
    },

    // Chrome sends each day's sessions; creators come from its rollups, by hashed id.
    async getSessions(range) {
      const [history, config] = await Promise.all([
        historyOf(range, systemZone()),
        api.browserConfig(),
      ]);
      // A platform excluded since its sessions were sent is left out, as its sites are.
      const excluded = config?.settings.excludedDomains ?? [];
      return history.activity.flatMap((day) =>
        day.sessions
          .filter((s) => !excluded.includes(PLATFORM_DOMAINS[s.platform]))
          .map((s): FeedSession => ({ ...s, day: day.day })),
      );
    },

    async getCreators(range, limit, platform) {
      return topCreators(await historyOf(range, systemZone()), limit, platform);
    },

    subscribe(onChange) {
      const visible = () => {
        if (document.visibilityState === 'visible') onChange();
      };
      const tick = setInterval(visible, REFRESH_MS);
      document.addEventListener('visibilitychange', visible);
      const unlisten = listen(CHANGED, onChange);
      return () => {
        clearInterval(tick);
        document.removeEventListener('visibilitychange', visible);
        void unlisten.then((stop) => {
          stop();
        });
      };
    },
  };
}
