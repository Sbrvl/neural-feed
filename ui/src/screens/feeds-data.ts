import { PLATFORMS } from '@neuralfeed/core/constants';
import type { DailyRollup, Platform } from '@neuralfeed/core/domain';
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
