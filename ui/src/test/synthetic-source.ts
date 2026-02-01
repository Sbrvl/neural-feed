import { SOURCES, type Source } from '@neuralfeed/core/constants';
import type { DailyRollup, Impression } from '@neuralfeed/core/domain';
import { chosenForYou } from '@neuralfeed/core/metrics/registry';
import { generateSyntheticData, syntheticRollups } from '@neuralfeed/core/fixtures/synthetic';
import { dayKey, type DayKey } from '@neuralfeed/core/time';
import type { CreatorTime, DataSource, FeedSession, UiSettings } from '../data';
import { spansFromVisits } from '../dashboard/spans';
import type { DaySpan } from '../modes';

export const TZ = 'Europe/Paris';
/** Friday night of the fifth synthetic week, after the day's last record. */
export const NOW = Date.parse('2026-12-18T22:45:00Z');

const DATA = generateSyntheticData({ start: '2026-11-16', days: 33, timeZone: TZ, seed: 7 });
const ROLLUPS = syntheticRollups(DATA);
const SPANS = spansFromVisits(DATA.visits);
const AUTHORS = new Map(DATA.items.flatMap((i) => (i.author ? [[i.key, i.author]] : [])));

export const SETTINGS: UiSettings = {
  timeZone: TZ,
  bedtimeMinute: 23 * 60,
  theme: 'system',
  firstDay: '2026-11-16',
  coverage: 'browser',
  platforms: {
    youtube: 'on',
    tiktok: 'on',
    instagram: 'needs-permission',
    linkedin: 'on',
    x: 'off',
    reddit: 'on',
  },
  excludedDomains: ['bank.example'],
  excludedCategories: ['banking', 'health'],
};

const inRange = (day: string, r: { from: string; to: string }) => day >= r.from && day <= r.to;

function chosen(impressions: readonly Impression[]): number | null {
  const ms = Object.fromEntries(SOURCES.map((s) => [s, 0])) as Record<Source, number>;
  for (const i of impressions) ms[i.source] += i.attendedMs;
  return chosenForYou(ms);
}

/**
 * The dashboard's data contract over five weeks of synthetic data, in memory. `empty` keeps the
 * settings but no records; `overrides` replaces single methods, to fail one.
 */
export function syntheticSource(
  options: {
    empty?: boolean;
    settings?: Partial<UiSettings>;
    overrides?: Partial<DataSource>;
  } = {},
): DataSource {
  const rollups: readonly DailyRollup[] = options.empty ? [] : ROLLUPS;
  const data = options.empty
    ? { sessions: [], impressions: [], visits: new Map<DayKey, DaySpan[]>() }
    : { sessions: DATA.sessions, impressions: DATA.impressions, visits: SPANS };
  const settings = {
    ...SETTINGS,
    ...(options.empty ? { firstDay: null } : {}),
    ...options.settings,
  };
  return {
    getRollups: (range, scope) =>
      Promise.resolve(
        rollups.filter((r) => inRange(r.day, range) && (scope === 'all' || r.scope === scope)),
      ),
    getSpans: (range) =>
      Promise.resolve(new Map([...data.visits].filter(([day]) => inRange(day, range)))),
    getTodayLive: () => {
      const day = dayKey(NOW, TZ);
      return Promise.resolve({
        day,
        now: NOW,
        rollups: rollups.filter((r) => r.day === day),
        spans: data.visits.get(day) ?? [],
      });
    },
    getSettings: () => Promise.resolve(settings),
    getSessions: (range) =>
      Promise.resolve(
        data.sessions
          .filter((s) => inRange(s.day, range))
          .map((s): FeedSession => ({
            id: s.id,
            platform: s.platform,
            day: s.day,
            startedAt: s.startedAt,
            endedAt: s.endedAt,
            attendedMs: s.attendedMs,
            posts: s.impressions,
            chosenShare: chosen(data.impressions.filter((i) => i.sessionId === s.id)),
            ...(s.intention ? { intention: s.intention } : {}),
          })),
      ),
    getCreators: (range, limit, platform) => {
      const totals = new Map<string, CreatorTime>();
      for (const i of data.impressions) {
        const handle = AUTHORS.get(i.itemKey);
        if (!handle || !inRange(i.day, range) || (platform && i.platform !== platform)) continue;
        const row = totals.get(`${i.platform}:${handle}`) ?? {
          handle,
          platform: i.platform,
          ms: 0,
        };
        row.ms += i.attendedMs;
        totals.set(`${i.platform}:${handle}`, row);
      }
      const ranked = [...totals.values()].sort((a, b) => b.ms - a.ms);
      return Promise.resolve({
        top: ranked.slice(0, limit),
        others: Math.max(0, ranked.length - limit),
        totalMs: ranked.reduce((a, c) => a + c.ms, 0),
      });
    },
    subscribe: () => () => undefined,
    ...options.overrides,
  };
}
