import {
  dwellBucket,
  hashHandle,
  MODES,
  QUICK_SKIP_MS,
  SCOPES,
  type Category,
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
import { UNCLASSIFIED } from '../taxonomy';
import { dayKey, type DayKey } from '../time';
import { apportion } from './apportion';
import { assertMinuteOfDay, isAfterBedtime, localSlices, ROLLOVER_MINUTE } from './clock';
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
  /** Local minute of the day the user's bedtime starts, 0 to 1439 (23:00 is 1380). */
  bedtimeMinute: number;
}

/** Everything recorded for one feed day. Records of other days are ignored. */
export interface DayRecords {
  impressions: readonly Impression[];
  /**
   * The items behind those impressions. An impression whose item is missing counts as source
   * `unknown`, `unclassified`, with no format or creator.
   */
  items: ReadonlyMap<ItemKey, FeedItem>;
  sessions: readonly Session[];
  /** Browser visits and desktop visits (see visitFromAppEvent). */
  visits: readonly Visit[];
}

const PLATFORM_DOMAINS: Readonly<Record<string, Platform>> = {
  'youtube.com': 'youtube',
  'tiktok.com': 'tiktok',
  'instagram.com': 'instagram',
  'linkedin.com': 'linkedin',
  'x.com': 'x',
  'twitter.com': 'x',
  'reddit.com': 'reddit',
};

/** The rollup scope for a registrable domain: its feed platform, or `web`. */
export function scopeForDomain(domain: string): Scope {
  return PLATFORM_DOMAINS[domain] ?? 'web';
}

/**
 * The mode a desktop app's time goes to, by its category (D36): an IDE or editor is creating, a
 * PDF reader or e-book app is deep reading, chat is communicating. The companion sees only which
 * app is in front, so this is a default per category, not a measurement.
 */
export const DESKTOP_MODE_BY_CATEGORY: Readonly<Record<Category, Mode>> = {
  social: 'scroll',
  news: 'other',
  longform: 'deep_read',
  reference: 'learn',
  learning: 'learn',
  video: 'watch',
  work: 'create',
  communication: 'communicate',
  ai: 'other',
  shopping: 'other',
  entertainment: 'other',
  other: 'other',
};

/** A full mode record with every mode at zero but the ones given. */
export function modeRecord(ms: Partial<Record<Mode, number>> = {}): Record<Mode, number> {
  return Object.fromEntries(MODES.map((mode) => [mode, ms[mode] ?? 0])) as Record<Mode, number>;
}

/** The stored visit for a desktop app interval; the whole interval goes to the category's mode. */
export function visitFromAppEvent(event: DesktopAppEvent, id: string, timeZone: string): Visit {
  return {
    id,
    category: event.appCategory,
    day: dayKey(event.startedAt, timeZone),
    startedAt: event.startedAt,
    endedAt: event.endedAt,
    msByMode: modeRecord({
      [DESKTOP_MODE_BY_CATEGORY[event.appCategory]]: event.endedAt - event.startedAt,
    }),
    source: 'desktop',
  };
}

interface Interval {
  startedAt: number;
  endedAt: number;
}

/** Parts of `interval` not covered by `cover` (sorted by start, may overlap). */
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

/** The mode with the most time; ties go to the earlier mode in MODES. */
function dominantMode(msByMode: Readonly<Record<Mode, number>>): Mode {
  return MODES.reduce((best, mode) => (msByMode[mode] > msByMode[best] ? mode : best));
}

interface Piece extends Interval {
  scope: Scope;
  site: string;
  category: Category;
  msByMode: Record<Mode, number>;
}

/**
 * Turns visits into non-overlapping pieces. Desktop time is trimmed wherever a browser visit
 * covers it, because the browser reports that time in more detail; a trimmed desktop visit keeps
 * the share of its attended time that matches the share of its interval left.
 */
function piecesOf(visits: readonly Visit[]): Piece[] {
  const browser = visits
    .filter((visit) => visit.source === 'browser')
    .sort((a, b) => a.startedAt - b.startedAt);
  const pieces: Piece[] = [];
  for (const visit of visits) {
    const site = visit.domain ?? `app:${visit.category}`;
    const scope = visit.domain === undefined ? 'desktop' : scopeForDomain(visit.domain);
    const base = { scope, site, category: visit.category };
    if (visit.source === 'browser') {
      pieces.push({
        ...base,
        startedAt: visit.startedAt,
        endedAt: visit.endedAt,
        msByMode: modeRecord(visit.msByMode),
      });
      continue;
    }
    const wall = visit.endedAt - visit.startedAt;
    const parts = subtract(visit, browser);
    const kept = parts.reduce((sum, part) => sum + part.endedAt - part.startedAt, 0);
    const modeMs = MODES.map((mode) => visit.msByMode[mode]);
    const attended = modeMs.reduce((sum, ms) => sum + ms, 0);
    const keptAttended = wall > 0 ? Math.round((attended * kept) / wall) : 0;
    const perPart = apportion(
      keptAttended,
      parts.map((part) => part.endedAt - part.startedAt),
    );
    parts.forEach((part, index) => {
      const split = apportion(perPart[index] ?? 0, modeMs);
      const msByMode = modeRecord(
        Object.fromEntries(MODES.map((mode, at) => [mode, split[at] ?? 0])),
      );
      pieces.push({ ...base, ...part, msByMode });
    });
  }
  return pieces;
}

const bump = (values: number[], index: number, by: number) => {
  values[index] = (values[index] ?? 0) + by;
};

/**
 * Folds one feed day's raw records into a rollup per scope that has any data, in SCOPES order.
 * Attended time comes from visits, split into local hours and the after-bedtime window
 * (bedtime to the 04:00 rollover, by the local clock, so DST changes are safe). Feed fields come
 * from impressions and sessions. Switches and focus blocks come from the day's timeline across
 * every scope.
 */
export function buildDailyRollups(
  day: DayKey,
  records: DayRecords,
  settings: RollupSettings,
): DailyRollup[] {
  assertMinuteOfDay(settings.bedtimeMinute);
  const rollups = new Map<Scope, DailyRollup>();
  const rollupFor = (scope: Scope): DailyRollup => {
    let rollup = rollups.get(scope);
    if (rollup === undefined) {
      rollup = emptyRollup(day, scope);
      rollups.set(scope, rollup);
    }
    return rollup;
  };

  const segments: TimelineSegment[] = [];
  const cuts = [settings.bedtimeMinute, ROLLOVER_MINUTE];
  for (const piece of piecesOf(records.visits.filter((visit) => visit.day === day))) {
    const attended = MODES.reduce((sum, mode) => sum + piece.msByMode[mode], 0);
    if (attended === 0) continue;
    const rollup = rollupFor(piece.scope);
    rollup.attendedMs += attended;
    for (const mode of MODES) rollup.msByMode[mode] += piece.msByMode[mode];
    rollup.msByCategory[piece.category] = (rollup.msByCategory[piece.category] ?? 0) + attended;
    const slices = localSlices(piece.startedAt, piece.endedAt, settings.timeZone, cuts);
    const shares = apportion(
      attended,
      slices.map((slice) => slice.ms),
    );
    slices.forEach((slice, index) => {
      const ms = shares[index] ?? 0;
      bump(rollup.msByHour, slice.hour, ms);
      if (isAfterBedtime(slice.minute, settings.bedtimeMinute)) rollup.afterBedtimeMs += ms;
    });
    segments.push({
      scope: piece.scope,
      site: piece.site,
      mode: dominantMode(piece.msByMode),
      startedAt: piece.startedAt,
      endedAt: piece.endedAt,
      attendedMs: attended,
    });
  }

  const creators = new Map<Platform, Record<string, number>>();
  for (const impression of records.impressions) {
    if (impression.day !== day) continue;
    const rollup = rollupFor(impression.platform);
    const item = records.items.get(impression.itemKey);
    const ms = impression.attendedMs;
    rollup.impressions += 1;
    bump(rollup.dwellHistogram, dwellBucket(ms), 1);
    if (ms < QUICK_SKIP_MS) rollup.quickSkips += 1;
    rollup.msBySource[item?.source ?? 'unknown'] += ms;
    const topic = item?.topic ?? UNCLASSIFIED;
    rollup.msByTopic[topic] = (rollup.msByTopic[topic] ?? 0) + ms;
    if (item === undefined) continue;
    rollup.msByFormat[item.format] = (rollup.msByFormat[item.format] ?? 0) + ms;
    if (item.author === undefined) continue;
    const byCreator = creators.get(impression.platform) ?? {};
    const key = hashHandle(impression.platform, item.author);
    byCreator[key] = (byCreator[key] ?? 0) + ms;
    creators.set(impression.platform, byCreator);
  }
  for (const [platform, byCreator] of creators)
    rollupFor(platform).creatorMs = capCreators(byCreator);

  for (const session of records.sessions)
    if (session.day === day) rollupFor(session.platform).sessionMs.push(session.attendedMs);

  const timeline = normaliseTimeline(segments);
  for (const [scope, count] of countSwitches(timeline)) rollupFor(scope).switches += count;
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
