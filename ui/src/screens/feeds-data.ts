import { PLATFORMS } from '@neuralfeed/core/constants';
import type { DailyRollup, Format, Platform } from '@neuralfeed/core/domain';
import { FORMAT_LABELS } from '@neuralfeed/core/labels';
import { addDays } from '@neuralfeed/core/time';
import type { DataSource } from '../data';
import { feedRollups, metrics, sourceShares, totals } from '../dashboard/model';
import { chosenWeek } from './week-data';

/** One platform's week, from its rollups. */
export function platformWeek(rollups: readonly DailyRollup[], platform: Platform) {
  const mine = rollups.filter((r) => r.scope === platform);
  const t = totals(mine);
  const m = metrics(mine);
  return {
    platform,
    ms: t.attendedMs,
    sources: sourceShares(t.msBySource),
    quickSkips: m.quick_skips,
    posts: t.impressions,
    sessions: t.sessionMs.length,
    longestMs: Math.max(0, ...t.sessionMs),
    formats: t.msByFormat,
  };
}
export type PlatformWeek = ReturnType<typeof platformWeek>;

export async function loadFeeds(source: DataSource, param: string | null) {
  const [live, settings] = await Promise.all([source.getTodayLive(), source.getSettings()]);
  const start = chosenWeek(param, live.day);
  const end = addDays(start, 6);
  const range = { from: start, to: end };
  const [week, lastWeek] = await Promise.all([
    source.getRollups(range, 'all'),
    source.getRollups({ from: addDays(start, -7), to: addDays(start, -1) }, 'all'),
  ]);
  const feeds = feedRollups(week);
  const before = feedRollups(lastWeek);
  return {
    live,
    settings,
    start,
    end,
    range,
    feeds,
    before,
    platforms: PLATFORMS.map((p) => ({
      now: platformWeek(feeds, p),
      before: platformWeek(before, p),
    })),
  };
}

export type FeedsData = Awaited<ReturnType<typeof loadFeeds>>;

// Shared by the Feeds screen and its drill-downs, which load apart from it.

export type FeedDrill = 'creators' | 'formats' | 'hours' | 'sessions';
export const DRILLS: readonly { id: FeedDrill; label: string; sub: string }[] = [
  { id: 'creators', label: 'Creators', sub: 'Who took your time' },
  { id: 'formats', label: 'Formats', sub: 'Short video to documents' },
  { id: 'hours', label: 'Hours', sub: 'Day by hour' },
  { id: 'sessions', label: 'Sessions', sub: 'The longest runs' },
];

export const formatName = (f: Format) =>
  FORMAT_LABELS[f].charAt(0).toUpperCase() + FORMAT_LABELS[f].slice(1);
