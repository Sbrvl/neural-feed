import { listen } from '@tauri-apps/api/event';
import {
  DEFAULT_BEDTIME_MINUTE,
  PLATFORMS,
  SENSITIVE_CATEGORIES,
} from '@neuralfeed/core/constants';
import type { DailyRollup, DesktopAppEvent, Scope, Visit } from '@neuralfeed/core/domain';
import { mergeTotals } from '@neuralfeed/core/rollup/merge';
import { addDays, dayKey, dayStart, type DayKey } from '@neuralfeed/core/time';
import type { DataSource, DayRange, PlatformAccess, UiSettings } from '@neuralfeed/ui';
import { spansFromVisits } from '@neuralfeed/ui/dashboard';
import { api, type History } from './api';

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

    // Sessions and creators come from raw feed records, which stay in the browser.
    getSessions: () => Promise.resolve([]),
    getCreators: () => Promise.resolve({ top: [], others: 0, totalMs: 0 }),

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
