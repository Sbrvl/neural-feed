import type { Platform, Visit } from '@neuralfeed/core/domain';
import type { DayKey } from '@neuralfeed/core/time';
import type { DaySpan } from '../modes';

/** Segments of one site and mode closer than this are one stretch on the strip. */
const JOIN_GAP_MS = 60_000;

/**
 * The day strips' stretches from stored visits: one span per run of a site in one mode, in time
 * order. Desktop visits are named by their category until the Mac app sends app names.
 */
export function spansFromVisits(visits: readonly Visit[]): Map<DayKey, DaySpan[]> {
  const byDay = new Map<DayKey, DaySpan[]>();
  const sorted = [...visits].sort((a, b) => a.startedAt - b.startedAt);
  for (const visit of sorted) {
    const site = visit.domain ?? visit.category;
    const spans = byDay.get(visit.day) ?? [];
    for (const segment of visit.segments) {
      if (segment.endedAt <= segment.startedAt) continue;
      const last = spans.at(-1);
      if (
        last &&
        last.site === site &&
        last.mode === segment.mode &&
        segment.startedAt - last.end < JOIN_GAP_MS
      ) {
        last.end = Math.max(last.end, segment.endedAt);
      } else {
        spans.push({
          start: segment.startedAt,
          end: segment.endedAt,
          mode: segment.mode,
          site,
          category: visit.category,
        });
      }
    }
    byDay.set(visit.day, spans);
  }
  return byDay;
}

/** Each platform's registrable domain, as spans and site rules name it. */
export const PLATFORM_DOMAINS: Readonly<Record<Platform, string>> = {
  youtube: 'youtube.com',
  tiktok: 'tiktok.com',
  instagram: 'instagram.com',
  linkedin: 'linkedin.com',
  x: 'x.com',
  reddit: 'reddit.com',
};

const FEED_DOMAINS = new Set(Object.values(PLATFORM_DOMAINS));
export const isFeedDomain = (site: string): boolean => FEED_DOMAINS.has(site);
