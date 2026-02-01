import {
  type Category,
  type DailyRollup,
  type FeedItem,
  type Format,
  type Impression,
  type ItemKey,
  type Mode,
  type Platform,
  type Session,
  type Source,
  type TopicId,
  type Visit,
} from '../domain';
import { buildDailyRollups } from '../rollup/build';
import { DEFAULT_BEDTIME_MINUTE } from '../rollup/clock';
import { sessionise } from '../rollup/sessions';
import { addDays, dayKey, minuteOfDay, type DayKey } from '../time';

/**
 * Deterministic synthetic data for a realistic person: a weekday of work (writing, docs, chat,
 * an IDE), reading, feeds at the usual moments and some scrolling after bedtime; weekends with
 * more video and feeds. Short-video time grows a little each week, so comparisons have something
 * to say. Used by golden tests and by the dashboard's demo mode.
 */
export interface SyntheticOptions {
  /** The first feed day; a Monday keeps weeks aligned. */
  start: DayKey;
  days: number;
  timeZone: string;
  seed: number;
}

export interface SyntheticData {
  timeZone: string;
  days: DayKey[];
  items: FeedItem[];
  impressions: Impression[];
  sessions: Session[];
  visits: Visit[];
}

export const DEFAULT_SYNTHETIC_OPTIONS: SyntheticOptions = {
  start: '2026-11-16',
  days: 35,
  timeZone: 'Europe/Paris',
  seed: 7,
};

type Random = () => number;

/** mulberry32: a small seeded generator, so the same seed always gives the same data. */
export function seededRandom(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/**
 * The instant the local clock in `timeZone` reads `minute` minutes after midnight starting
 * `day` (past 1440 is the next morning). Exact away from DST changes, which fixtures avoid.
 */
export function localInstant(day: DayKey, minute: number, timeZone: string): number {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  const target = Date.UTC(year, month - 1, date) + minute * 60_000;
  let guess = target;
  for (let pass = 0; pass < 3; pass++) {
    const drift = minuteOfDay(guess, timeZone) - (((minute % 1_440) + 1_440) % 1_440);
    guess -= (((((drift + 720) % 1_440) + 1_440) % 1_440) - 720) * 60_000;
  }
  return guess;
}

function pick<T extends string>(random: Random, weights: Readonly<Partial<Record<T, number>>>): T {
  const entries = Object.entries(weights) as [T, number][];
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = random() * total;
  // Float rounding can leave roll at 0 after the last weight; findIndex then gives -1, the last.
  const chosen = entries.at(entries.findIndex(([, weight]) => (roll -= weight) < 0));
  if (chosen === undefined) throw new RangeError('Nothing to pick from');
  return chosen[0];
}

const between = (random: Random, low: number, high: number) => low + random() * (high - low);

interface PlatformProfile {
  domain: string;
  category: Category;
  mode: Mode;
  formats: Partial<Record<Format, number>>;
  sources: Partial<Record<Source, number>>;
  topics: Partial<Record<TopicId, number>>;
  /** Mean seconds on a post that holds attention. */
  holdSeconds: number;
}

const PROFILES: Readonly<Record<Platform, PlatformProfile>> = {
  tiktok: {
    domain: 'tiktok.com',
    category: 'social',
    mode: 'scroll',
    formats: { short_video: 96, live: 2, carousel: 2 },
    sources: { suggested: 84, sponsored: 7, followed: 7, unknown: 2 },
    topics: {
      comedy: 30,
      food_drink: 12,
      music: 12,
      fashion_beauty: 10,
      animals_nature: 10,
      sports: 8,
      unclassified: 18,
    },
    holdSeconds: 14,
  },
  instagram: {
    domain: 'instagram.com',
    category: 'social',
    mode: 'scroll',
    formats: { image: 35, carousel: 25, short_video: 40 },
    sources: { followed: 48, suggested: 34, sponsored: 15, unknown: 3 },
    topics: {
      travel: 18,
      food_drink: 15,
      fashion_beauty: 15,
      art_design: 14,
      relationships: 8,
      celebrity: 10,
      unclassified: 20,
    },
    holdSeconds: 6,
  },
  youtube: {
    domain: 'youtube.com',
    category: 'video',
    mode: 'watch',
    formats: { long_video: 70, short_video: 30 },
    sources: { suggested: 70, followed: 20, searched: 7, sponsored: 3 },
    topics: {
      technology: 22,
      science: 15,
      gaming: 15,
      music: 12,
      education: 14,
      film_tv: 12,
      unclassified: 10,
    },
    holdSeconds: 240,
  },
  linkedin: {
    domain: 'linkedin.com',
    category: 'social',
    mode: 'scroll',
    formats: { text: 45, image: 20, document: 15, link: 12, short_video: 8 },
    sources: { followed: 55, suggested: 33, sponsored: 10, unknown: 2 },
    topics: {
      careers_work: 40,
      technology: 25,
      business_finance: 20,
      self_improvement: 10,
      unclassified: 5,
    },
    holdSeconds: 9,
  },
  x: {
    domain: 'x.com',
    category: 'social',
    mode: 'scroll',
    formats: { text: 55, image: 25, short_video: 15, link: 5 },
    sources: { suggested: 58, followed: 35, sponsored: 5, unknown: 2 },
    topics: { news_politics: 35, technology: 25, sports: 10, comedy: 15, unclassified: 15 },
    holdSeconds: 7,
  },
  reddit: {
    domain: 'reddit.com',
    category: 'social',
    mode: 'scroll',
    formats: { text: 40, image: 30, link: 20, short_video: 10 },
    sources: { followed: 58, suggested: 30, sponsored: 9, unknown: 3 },
    topics: { gaming: 20, technology: 20, comedy: 15, science: 10, film_tv: 15, unclassified: 20 },
    holdSeconds: 12,
  },
};

type Activity =
  | { kind: 'feed'; platform: Platform; start: number; minutes: number }
  | {
      kind: 'site';
      domain: string;
      category: Category;
      mode: Mode;
      start: number;
      minutes: number;
      wordBucket?: number;
      topic?: TopicId;
    }
  | { kind: 'app'; category: Category; mode: Mode; start: number; minutes: number };

/** One day's plan, in local minutes after midnight (past 1440 is after midnight). */
function planDay(random: Random, weekday: number, week: number): Activity[] {
  const growth = 1 + 0.15 * week;
  const feed = (platform: Platform, start: number, low: number, high: number): Activity => ({
    kind: 'feed',
    platform,
    start: start + between(random, -10, 10),
    minutes: between(random, low, high) * (platform === 'tiktok' ? growth : 1),
  });
  const site = (
    domain: string,
    category: Category,
    mode: Mode,
    start: number,
    low: number,
    high: number,
    extra: { wordBucket?: number; topic?: TopicId } = {},
  ): Activity => ({
    kind: 'site',
    domain,
    category,
    mode,
    start,
    minutes: between(random, low, high),
    ...extra,
  });
  const app = (
    category: Category,
    mode: Mode,
    start: number,
    low: number,
    high: number,
  ): Activity => ({
    kind: 'app',
    category,
    mode,
    start,
    minutes: between(random, low, high),
  });
  const plan: Activity[] = [];
  const weekend = weekday >= 5;
  if (weekend) {
    plan.push(
      feed('instagram', 600, 15, 35),
      site('theguardian.com', 'news', 'other', 650, 10, 20),
    );
    plan.push(
      site('longreads.com', 'longform', 'deep_read', 690, 15, 45, {
        wordBucket: 4,
        topic: 'science',
      }),
    );
    plan.push(
      feed('reddit', 780, 15, 40),
      feed('youtube', 900, 40, 110),
      feed('tiktok', 1_200, 20, 50),
    );
  } else {
    plan.push(feed('instagram', 460, 8, 18), app('communication', 'communicate', 540, 5, 12));
    plan.push(site('docs.google.com', 'work', 'create', 555, 35, 75));
    plan.push(site('mail.google.com', 'communication', 'communicate', 640, 8, 15));
    plan.push(feed('linkedin', 660, 5, 15));
    plan.push(
      site('nytimes.com', 'longform', 'deep_read', 680, 8, 25, {
        wordBucket: 3,
        topic: 'news_politics',
      }),
    );
    plan.push(feed('x', 750, 10, 25), feed('reddit', 780, 5, 15));
    plan.push(
      site('developer.mozilla.org', 'reference', 'learn', 840, 20, 40, {
        wordBucket: 2,
        topic: 'technology',
      }),
    );
    plan.push(
      app('work', 'create', 885, 35 / growth, 95 / growth),
      site('github.com', 'work', 'create', 990, 10, 30),
    );
    plan.push(site('chatgpt.com', 'ai', 'other', 1_030, 5, 15), feed('youtube', 1_110, 20, 60));
    plan.push(feed('tiktok', 1_260, 15, 35));
  }
  if (random() < 0.4 + 0.1 * week) plan.push(feed('tiktok', 1_390, 10, 30 * growth));
  if (random() < 0.15) plan.push(feed('reddit', 1_460, 10, 25));
  return plan;
}

interface Builder {
  random: Random;
  timeZone: string;
  items: FeedItem[];
  /** Every focal visit, fast passes included; only those of MIN_IMPRESSION_MS become impressions. */
  focal: Omit<Impression, 'sessionId'>[];
  visits: Visit[];
  ids: number;
}

const nextId = (builder: Builder, prefix: string) => `${prefix}${(builder.ids++).toString(36)}`;

/** A quick look at mail in the middle of something else. */
const INTERRUPTION = {
  domain: 'mail.google.com',
  category: 'communication',
  mode: 'communicate',
} as const;

/** Visits of one to four minutes over [from, to), each mostly in `mode`. */
function addVisits(
  builder: Builder,
  activity:
    | Extract<Activity, { kind: 'site' | 'app' }>
    | { domain: string; category: Category; mode: Mode },
  from: number,
  to: number,
  source: Visit['source'],
  interruptible: boolean,
) {
  const { random } = builder;
  const { mode } = activity;
  let at = from;
  while (at < to) {
    const end = Math.min(to, at + Math.round(between(random, 60_000, 240_000)));
    const wall = end - at;
    const attended = source === 'desktop' ? wall : Math.round(wall * between(random, 0.95, 1));
    const side =
      mode === 'create' || mode === 'deep_read'
        ? Math.round(attended * between(random, 0, 0.06))
        : 0;
    const visit: Visit = {
      id: nextId(builder, 'v'),
      category: activity.category,
      day: dayKey(at, builder.timeZone),
      startedAt: at,
      endedAt: end,
      segments: [{ mode, startedAt: at, endedAt: at + attended - side }],
      source,
    };
    if (side > 0)
      visit.segments.push({
        mode: 'other',
        startedAt: at + attended - side,
        endedAt: at + attended,
      });
    if ('domain' in activity) visit.domain = activity.domain;
    if ('wordBucket' in activity && activity.wordBucket !== undefined)
      visit.wordBucket = activity.wordBucket;
    if ('topic' in activity && activity.topic !== undefined) visit.topic = activity.topic;
    builder.visits.push(visit);
    at = end;
    if (interruptible && at < to && random() < 0.2) {
      const back = Math.min(to, at + Math.round(between(random, 15_000, 50_000)));
      addVisits(builder, INTERRUPTION, at, back, 'browser', false);
      at = back;
    }
  }
}

/** Impressions over [from, to): mostly fresh items, many quick skips, some long holds. */
function addFeed(builder: Builder, platform: Platform, from: number, to: number) {
  const { random } = builder;
  const profile = PROFILES[platform];
  let at = from;
  while (at < to) {
    const roll = random();
    const seconds =
      roll < 0.1
        ? between(random, 0.3, 0.95)
        : roll < 0.42
          ? between(random, 1, 3)
          : roll < 0.8
            ? between(random, 3, profile.holdSeconds)
            : between(random, profile.holdSeconds, profile.holdSeconds * 4);
    const attendedMs = Math.round(seconds * 1_000);
    const endedAt = Math.min(to, at + attendedMs + Math.round(between(random, 0, 400)));
    if (endedAt <= at) break;
    const key: ItemKey = `${platform}:${nextId(builder, 'p')}`;
    const item: FeedItem = {
      key,
      platform,
      format: pick(random, profile.formats),
      source: pick(random, profile.sources),
      topic: pick(random, profile.topics),
      author: `creator${Math.floor(random() ** 2 * 80)}`,
      firstSeenAt: at,
    };
    builder.items.push(item);
    builder.focal.push({
      id: nextId(builder, 'i'),
      itemKey: key,
      platform,
      source: item.source,
      day: dayKey(at, builder.timeZone),
      startedAt: at,
      endedAt,
      attendedMs: Math.min(attendedMs, endedAt - at),
      expanded: random() < 0.03,
    });
    at = endedAt + Math.round(between(random, 300, 1_500));
  }
  const { domain, category, mode } = profile;
  addVisits(builder, { domain, category, mode }, from, to, 'browser', false);
}

/** Synthetic raw records for `days` days. The same options always give the same records. */
export function generateSyntheticData(options: Partial<SyntheticOptions> = {}): SyntheticData {
  const { start, days, timeZone, seed } = { ...DEFAULT_SYNTHETIC_OPTIONS, ...options };
  const builder: Builder = {
    random: seededRandom(seed),
    timeZone,
    items: [],
    focal: [],
    visits: [],
    ids: 0,
  };
  const dayKeys = Array.from({ length: days }, (_, offset) => addDays(start, offset));
  dayKeys.forEach((day, offset) => {
    const weekday = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
    let cursor = -Infinity;
    for (const activity of planDay(builder.random, weekday, Math.floor(offset / 7))) {
      const from = Math.max(
        localInstant(day, Math.round(activity.start), timeZone),
        cursor + 30_000,
      );
      const to = from + Math.round(activity.minutes * 60_000);
      if (activity.kind === 'feed') addFeed(builder, activity.platform, from, to);
      else
        addVisits(
          builder,
          activity,
          from,
          to,
          activity.kind === 'app' ? 'desktop' : 'browser',
          true,
        );
      cursor = to;
    }
  });
  const groups = sessionise(builder.focal);
  const sessionOf = new Map(
    groups.flatMap(({ session, impressionIds }) => impressionIds.map((id) => [id, session.id])),
  );
  return {
    timeZone,
    days: dayKeys,
    items: builder.items,
    impressions: builder.focal.flatMap((visit) => {
      const sessionId = sessionOf.get(visit.id);
      return sessionId === undefined ? [] : [{ ...visit, sessionId }];
    }),
    sessions: groups.map((group) => group.session),
    visits: builder.visits,
  };
}

/** Every day's rollups for synthetic data, in day order. */
export function syntheticRollups(
  data: SyntheticData,
  bedtimeMinute = DEFAULT_BEDTIME_MINUTE,
): DailyRollup[] {
  const items = new Map(data.items.map((item) => [item.key, item]));
  const byDay = <T extends { day: DayKey }>(records: readonly T[]) => {
    const grouped = new Map<DayKey, T[]>();
    for (const record of records)
      grouped.set(record.day, [...(grouped.get(record.day) ?? []), record]);
    return grouped;
  };
  const impressions = byDay(data.impressions);
  const sessions = byDay(data.sessions);
  const visits = byDay(data.visits);
  return data.days.flatMap((day) =>
    buildDailyRollups(
      day,
      {
        impressions: impressions.get(day) ?? [],
        items,
        sessions: sessions.get(day) ?? [],
        visits: visits.get(day) ?? [],
      },
      { timeZone: data.timeZone, bedtimeMinute },
    ),
  );
}
