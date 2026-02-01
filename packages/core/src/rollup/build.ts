import {
  dwellBucket,
  hashHandle,
  PLATFORMS,
  QUICK_SKIP_MS,
  SCOPES,
  type DailyRollup,
  type DesktopAppEvent,
  type FeedItem,
  type Impression,
  type ItemKey,
  type Mode,
  type Platform,
  type Scope,
  type Session,
  type Visit,
} from '../domain';
import { PLATFORM_ORIGINS, registrableDomain } from '../hosts';
import { UNCLASSIFIED } from '../taxonomy';
import { addDays, dayKey, dayStart, type DayKey } from '../time';
import { assertBedtimeMinute, isAfterBedtime, localSlices, ROLLOVER_MINUTE } from './clock';
import { capCreators, emptyRollup } from './merge';
import {
  countSwitches,
  detectFocusBlocks,
  normaliseTimeline,
  type TimelineSegment,
} from './timeline';

export interface RollupSettings {
  /** The user's IANA time zone, such as `Europe/Paris`. */
  timeZone: string;
  /** Local minute of the day the user's bedtime starts, 18:00 to 03:59 (23:00 is 1380). */
  bedtimeMinute: number;
}

/** Everything recorded for one feed day. Records of other days are ignored. */
export interface DayRecords {
  impressions: readonly Impression[];
  /** The items behind those impressions, for topic, format and creator. */
  items: ReadonlyMap<ItemKey, FeedItem>;
  /** Sessions, for their lengths and fast passes. */
  sessions: readonly Session[];
  /** Browser visits and desktop visits (see visitsFromAppEvent). */
  visits: readonly Visit[];
}

/** Each platform's registrable domains, from its feed origins. */
const PLATFORM_BY_DOMAIN = new Map<string, Platform>(
  PLATFORMS.flatMap((platform) =>
    PLATFORM_ORIGINS[platform].flatMap((origin) => {
      const domain = registrableDomain(origin.replace(/^https:\/\//, '').replace(/\/\*$/, ''));
      return domain === null ? [] : [[domain, platform] as const];
    }),
  ),
);

/** The rollup scope for a registrable domain: its feed platform, or `web`. */
export function scopeForDomain(domain: string): Scope {
  return PLATFORM_BY_DOMAIN.get(domain) ?? 'web';
}

/**
 * The stored visits for a desktop app interval, split at each 04:00 rollover so every visit
 * belongs to one day. The first keeps the event's id; later parts add `~1`, `~2`...
 */
export function visitsFromAppEvent(event: DesktopAppEvent, timeZone: string): Visit[] {
  const visits: Visit[] = [];
  let startedAt = event.startedAt;
  while (startedAt < event.endedAt) {
    const day = dayKey(startedAt, timeZone);
    const endedAt = Math.min(event.endedAt, dayStart(addDays(day, 1), timeZone));
    const part = visits.length;
    visits.push({
      id: part === 0 ? event.id : `${event.id.slice(0, 60)}~${part}`,
      category: event.appCategory,
      day,
      startedAt,
      endedAt,
      segments: [{ mode: event.mode, startedAt, endedAt }],
      source: 'desktop',
    });
    startedAt = endedAt;
  }
  return visits;
}

interface Interval {
  startedAt: number;
  endedAt: number;
}

/** Parts of `interval` not covered by `cover` (sorted by start; may overlap). */
function subtract(interval: Interval, cover: readonly Interval[]): Interval[] {
  const parts: Interval[] = [];
  let at = interval.startedAt;
  for (const block of cover) {
    if (block.endedAt <= at) continue;
    if (block.startedAt >= interval.endedAt) break;
    if (block.startedAt > at) parts.push({ startedAt: at, endedAt: block.startedAt });
    at = Math.max(at, block.endedAt);
  }
  if (at < interval.endedAt) parts.push({ startedAt: at, endedAt: interval.endedAt });
  return parts;
}

interface Piece extends TimelineSegment {
  category: Visit['category'];
  /** A desktop piece inside a browser visit's span, filling a gap where the browser was idle. */
  idleFill: boolean;
}

/**
 * Every attended mode segment of the day as a timeline piece, with no instant counted twice.
 * Overlapping browser segments (two tabs reporting at once) are trimmed to the earlier one.
 * Desktop segments are trimmed wherever the browser reports attended time, because the browser
 * knows that time in more detail, and then against each other.
 */
function piecesOf(visits: readonly Visit[]): Piece[] {
  const piece = (visit: Visit, mode: Mode, part: Interval, idleFill: boolean): Piece => ({
    scope: visit.domain === undefined ? 'desktop' : scopeForDomain(visit.domain),
    site: visit.domain ?? `app:${visit.category}`,
    category: visit.category,
    mode,
    startedAt: part.startedAt,
    endedAt: part.endedAt,
    attendedMs: part.endedAt - part.startedAt,
    idleFill,
  });
  const browserVisits = visits.filter((visit) => visit.source === 'browser');
  const browser = normaliseTimeline(
    browserVisits.flatMap((visit) =>
      visit.segments.map((segment) => piece(visit, segment.mode, segment, false)),
    ),
  );
  const insideBrowserVisit = (part: Interval) =>
    browserVisits.some(
      (visit) => visit.startedAt <= part.startedAt && part.endedAt <= visit.endedAt,
    );
  const desktop = normaliseTimeline(
    visits
      .filter((visit) => visit.source === 'desktop')
      .flatMap((visit) =>
        visit.segments.flatMap((segment) =>
          subtract(segment, browser).map((part) =>
            piece(visit, segment.mode, part, insideBrowserVisit(part)),
          ),
        ),
      ),
  );
  return [...browser, ...desktop];
}

const bump = (values: number[], index: number, by: number) => {
  values[index] = (values[index] ?? 0) + by;
};

/** Mode time, category, hours and after-bedtime time for each piece. */
function foldVisits(
  pieces: readonly Piece[],
  rollupFor: (scope: Scope) => DailyRollup,
  settings: RollupSettings,
) {
  const cuts = [settings.bedtimeMinute, ROLLOVER_MINUTE];
  for (const piece of pieces) {
    const rollup = rollupFor(piece.scope);
    rollup.attendedMs += piece.attendedMs;
    rollup.msByMode[piece.mode] += piece.attendedMs;
    rollup.msByCategory[piece.category] =
      (rollup.msByCategory[piece.category] ?? 0) + piece.attendedMs;
    for (const slice of localSlices(piece.startedAt, piece.endedAt, settings.timeZone, cuts)) {
      bump(rollup.msByHour, slice.hour, slice.ms);
      if (isAfterBedtime(slice.minute, settings.bedtimeMinute)) rollup.afterBedtimeMs += slice.ms;
    }
  }
}

/** Items seen, dwell, sources, topics, formats and creators from impressions. */
function foldImpressions(
  impressions: readonly Impression[],
  items: ReadonlyMap<ItemKey, FeedItem>,
  rollupFor: (scope: Scope) => DailyRollup,
) {
  const creators = new Map<Platform, Record<string, number>>();
  // A day has far fewer creators than impressions, and hashing each impression's handle was most
  // of a heavy day's fold (docs/performance.md).
  const hashes = new Map<string, string>();
  for (const impression of impressions) {
    const rollup = rollupFor(impression.platform);
    const item = items.get(impression.itemKey);
    const ms = impression.attendedMs;
    rollup.impressions += 1;
    rollup.itemsSeen += 1;
    bump(rollup.dwellHistogram, dwellBucket(ms), 1);
    if (ms < QUICK_SKIP_MS) rollup.quickSkips += 1;
    rollup.msBySource[impression.source] += ms;
    const topic = item?.topic ?? UNCLASSIFIED;
    rollup.msByTopic[topic] = (rollup.msByTopic[topic] ?? 0) + ms;
    if (item === undefined) continue;
    rollup.msByFormat[item.format] = (rollup.msByFormat[item.format] ?? 0) + ms;
    if (item.author === undefined) continue;
    const byCreator = creators.get(impression.platform) ?? {};
    const handle = `${impression.platform}:${item.author}`;
    let key = hashes.get(handle);
    if (key === undefined) {
      key = hashHandle(impression.platform, item.author);
      hashes.set(handle, key);
    }
    byCreator[key] = (byCreator[key] ?? 0) + ms;
    creators.set(impression.platform, byCreator);
  }
  for (const [platform, byCreator] of creators)
    rollupFor(platform).creatorMs = capCreators(byCreator);
}

/**
 * Folds one feed day's raw records into a rollup per scope that has any data, in SCOPES order.
 * Attended time comes from visits' mode segments, cut into local hours and the after-bedtime
 * window (bedtime to the 04:00 rollover, on the local clock, so DST changes are safe). Feed
 * fields come from impressions, with sessions adding their lengths and fast passes. Switches and
 * focus blocks come from the day's timeline across every scope. Deterministic, so the current
 * day can be rebuilt from raw data at any time.
 */
export function buildDailyRollups(
  day: DayKey,
  records: DayRecords,
  settings: RollupSettings,
): DailyRollup[] {
  assertBedtimeMinute(settings.bedtimeMinute);
  const rollups = new Map<Scope, DailyRollup>();
  const rollupFor = (scope: Scope): DailyRollup => {
    let rollup = rollups.get(scope);
    if (rollup === undefined) {
      rollup = emptyRollup(day, scope);
      rollups.set(scope, rollup);
    }
    return rollup;
  };
  const onDay = <T extends { day: DayKey }>(records: readonly T[]) =>
    records.filter((record) => record.day === day);

  const pieces = piecesOf(onDay(records.visits));
  foldVisits(pieces, rollupFor, settings);
  foldImpressions(onDay(records.impressions), records.items, rollupFor);
  for (const session of onDay(records.sessions)) {
    const rollup = rollupFor(session.platform);
    rollup.sessionMs.push(session.attendedMs);
    rollup.itemsSeen += session.fastPasses;
    rollup.quickSkips += session.fastPasses;
    bump(rollup.dwellHistogram, 0, session.fastPasses);
  }
  const timeline = normaliseTimeline(pieces);
  // A desktop app shown while the browser idled is not a change of activity.
  const switches = countSwitches(timeline.filter((piece) => !piece.idleFill));
  for (const [scope, count] of switches) rollupFor(scope).switches += count;
  for (const block of detectFocusBlocks(timeline))
    rollupFor(block.scope).focusBlocks.push(block.ms);

  return SCOPES.flatMap((scope) => {
    const rollup = rollups.get(scope);
    if (rollup === undefined) return [];
    rollup.sessionMs.sort((a, b) => b - a);
    rollup.focusBlocks.sort((a, b) => b - a);
    return [rollup];
  });
}
