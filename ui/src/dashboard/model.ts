import { ACTIVE_MODES, FOCUS_BLOCK_MS, FOCUS_GAP_MS, PLATFORMS } from '@neuralfeed/core/constants';
import { weekDays, weekStart } from '@neuralfeed/core/compare';
import type { DailyRollup, Platform, Scope, Source } from '@neuralfeed/core/domain';
import { chosenForYou, computeMetrics, type MetricValues } from '@neuralfeed/core/metrics/registry';
import { sumRollups, type RollupTotals } from '@neuralfeed/core/rollup/merge';
import { addDays, type DayKey } from '@neuralfeed/core/time';
import type { Coverage } from './copy';
import { MODES, msByMode, spanMs, type DaySpan, type Mode } from '../modes';

/*
 * Pure readings of rollups and spans for the dashboard screens: no storage, no React, so the
 * extension and the Mac app show the same numbers from the same records.
 */

export { weekDays, weekStart };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

const parts = (day: DayKey) => day.split('-').map(Number) as [number, number, number];

/** "Saturday 19 Dec". */
export function dayLabel(day: DayKey): string {
  const [y, m, d] = parts(day);
  return `${WEEKDAY_NAMES[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] ?? ''} ${d} ${MONTHS[m - 1] ?? ''}`;
}

/** "7 – 13 Dec", or "30 Nov – 6 Dec" across a month. */
export function rangeLabel(from: DayKey, to: DayKey): string {
  const [, m1, d1] = parts(from);
  const [, m2, d2] = parts(to);
  return m1 === m2
    ? `${d1} – ${d2} ${MONTHS[m2 - 1] ?? ''}`
    : `${d1} ${MONTHS[m1 - 1] ?? ''} – ${d2} ${MONTHS[m2 - 1] ?? ''}`;
}

/** "7 Dec". */
export function shortDate(day: DayKey): string {
  const [, m, d] = parts(day);
  return `${d} ${MONTHS[m - 1] ?? ''}`;
}

/** The ISO week number, which starts on Monday like the readout's weeks. */
export function isoWeek(day: DayKey): number {
  const [y, m, d] = parts(day);
  // A week belongs to the year of its Thursday; week 1 holds 4 January.
  const thursday = (date: Date) => {
    date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7) + 3);
    return date;
  };
  const target = thursday(new Date(Date.UTC(y, m - 1, d)));
  const first = thursday(new Date(Date.UTC(target.getUTCFullYear(), 0, 4)));
  return 1 + Math.round((target.getTime() - first.getTime()) / 604_800_000);
}

/** The days of the week starting `start` that have begun by `today`. */
export const daysSoFar = (start: DayKey, today: DayKey): DayKey[] =>
  weekDays(start).filter((day) => day <= today);

export const isFeedScope = (scope: Scope): scope is Platform =>
  (PLATFORMS as readonly string[]).includes(scope);

export const feedRollups = (rollups: readonly DailyRollup[]): DailyRollup[] =>
  rollups.filter((r) => isFeedScope(r.scope));

export const totals = (rollups: readonly DailyRollup[]): RollupTotals => sumRollups(rollups);

/** The label follows the data: the whole Mac when the Mac app recorded any of these days. */
export const coverageOf = (rollups: readonly DailyRollup[]): Coverage =>
  rollups.some((r) => r.scope === 'desktop') ? 'mac' : 'browser';

export const metrics = (rollups: readonly DailyRollup[]): MetricValues =>
  computeMetrics({ rollups });

export const forDay = (rollups: readonly DailyRollup[], day: DayKey): DailyRollup[] =>
  rollups.filter((r) => r.day === day);

/**
 * Who put the feed time there. Chosen and sponsored are shares of the labelled time, as core's
 * chosen_for_you; unknown is the share of all feed time that couldn't be labelled.
 */
export interface SourceShares {
  chosen: number;
  sponsored: number;
  unknown: number;
}

export function sourceShares(msBySource: Readonly<Record<Source, number>>): SourceShares {
  const total = Object.values(msBySource).reduce((a, b) => a + b, 0);
  const labelled = total - msBySource.unknown;
  return {
    chosen: chosenForYou(msBySource) ?? 0,
    sponsored: labelled > 0 ? msBySource.sponsored / labelled : 0,
    unknown: total > 0 ? msBySource.unknown / total : 0,
  };
}

/** A stretch of one mode on the merged timeline; `sites` in the order they were visited. */
export interface Stretch extends DaySpan {
  sites: string[];
}

/** Runs of one mode across sites, with gaps under FOCUS_GAP_MS joined (focus blocks, D39). */
export function stretches(spans: readonly DaySpan[]): Stretch[] {
  const out: (Stretch & { by: Map<string, number> })[] = [];
  for (const s of [...spans].sort((a, b) => a.start - b.start)) {
    const last = out.at(-1);
    if (last && last.mode === s.mode && s.start - last.end < FOCUS_GAP_MS) {
      last.end = Math.max(last.end, s.end);
      if (!last.sites.includes(s.site)) last.sites.push(s.site);
      last.by.set(s.site, (last.by.get(s.site) ?? 0) + spanMs(s));
    } else {
      out.push({ ...s, sites: [s.site], by: new Map([[s.site, spanMs(s)]]) });
    }
  }
  // Named by the site with the most time in it.
  return out.map(({ by, ...st }) => ({
    ...st,
    site: [...by].reduce((a, b) => (b[1] > a[1] ? b : a))[0],
  }));
}

/** "on github.com", "in Xcode and on figma.com": apps have no dot in their name. */
export const placeOf = (st: Pick<Stretch, 'sites'>): string =>
  st.sites.map((s) => (s.includes('.') ? 'on ' : 'in ') + s).join(' and ');

export const isFocusBlock = (s: DaySpan): boolean =>
  spanMs(s) >= FOCUS_BLOCK_MS && ACTIVE_MODES.includes(s.mode);

export interface SpanSummary {
  byMode: Record<Mode, number>;
  totalMs: number;
  activeMs: number;
  activeShare: number;
  focus: Stretch[];
  focusMs: number;
  longest: Stretch | undefined;
}

/** What the day strip says about a set of spans: the whole day or a scrubbed stretch. */
export function summarise(spans: readonly DaySpan[]): SpanSummary {
  const byMode = msByMode(spans);
  const totalMs = MODES.reduce((a, m) => a + byMode[m], 0);
  const activeMs = ACTIVE_MODES.reduce((a, m) => a + byMode[m], 0);
  const merged = stretches(spans);
  const focus = merged.filter(isFocusBlock);
  return {
    byMode,
    totalMs,
    activeMs,
    activeShare: totalMs ? activeMs / totalMs : 0,
    focus,
    focusMs: focus.reduce((a, s) => a + spanMs(s), 0),
    longest: merged.reduce<Stretch | undefined>(
      (best, s) => (!best || spanMs(s) > spanMs(best) ? s : best),
      undefined,
    ),
  };
}

/** Time per site or app with its mode mix, most time first. */
export interface SiteTime {
  /** A registrable domain, an app's name, or a category for app time recorded without one. */
  site: string;
  ms: number;
  /** Share of the site's time in each mode, modes with time only. */
  modes: Partial<Record<Mode, number>>;
  category: DaySpan['category'];
  /** Set for an app, to draw its icon. */
  bundleId?: string;
}

/** Time in one mode on one site or app. */
export interface SiteRow {
  site: string;
  mode: Mode;
  ms: number;
  category?: DaySpan['category'];
  bundleId?: string;
}

/** Rows summed per site, keeping the first row's category and app. */
export function siteTotals(rows: Iterable<SiteRow>): SiteTime[] {
  const sites = new Map<string, { first: SiteRow; ms: number; byMode: Map<Mode, number> }>();
  for (const row of rows) {
    const site = sites.get(row.site) ?? { first: row, ms: 0, byMode: new Map<Mode, number>() };
    site.ms += row.ms;
    site.byMode.set(row.mode, (site.byMode.get(row.mode) ?? 0) + row.ms);
    sites.set(row.site, site);
  }
  return [...sites]
    .map(([site, { first, ms, byMode }]) => ({
      site,
      ms,
      category: first.category,
      modes: Object.fromEntries(
        MODES.filter((m) => byMode.has(m)).map((m) => [m, (byMode.get(m) ?? 0) / (ms || 1)]),
      ),
      ...(first.bundleId === undefined ? {} : { bundleId: first.bundleId }),
    }))
    .filter((s) => s.ms > 0)
    .sort((a, b) => b.ms - a.ms);
}

export function siteTimes(spans: readonly DaySpan[]): SiteTime[] {
  return siteTotals(
    spans.map((s) => ({ site: s.site, mode: s.mode, ms: spanMs(s), category: s.category })),
  );
}

const SLOT_MS = 5 * 60_000;

/**
 * A typical day from earlier days of the same weekday, mapped onto `start`: each five-minute
 * slot takes the mode most of those days had at that time since their own start, when at least
 * half of them had any. Needs four earlier days; fewer gives none.
 */
export function typicalDay(
  days: readonly { start: number; spans: readonly DaySpan[] }[],
  start: number,
  end: number,
): DaySpan[] {
  if (days.length < 4) return [];
  const slots = Math.ceil((end - start) / SLOT_MS);
  const out: DaySpan[] = [];
  for (let i = 0; i < slots; i++) {
    const votes = new Map<Mode, number>();
    for (const day of days) {
      const at = day.start + i * SLOT_MS + SLOT_MS / 2;
      const hit = day.spans.find((s) => s.start <= at && at < s.end);
      if (hit) votes.set(hit.mode, (votes.get(hit.mode) ?? 0) + 1);
    }
    const total = [...votes.values()].reduce((a, b) => a + b, 0);
    if (total * 2 < days.length) continue;
    const [mode] = [...votes].reduce((a, b) => (b[1] > a[1] ? b : a));
    const from = start + i * SLOT_MS;
    const last = out.at(-1);
    if (last && last.mode === mode && last.end === from) last.end = Math.min(end, from + SLOT_MS);
    else out.push({ start: from, end: Math.min(end, from + SLOT_MS), mode, site: 'typical' });
  }
  return out;
}

/** "23:00" for a local minute of the day. */
export const localTime = (minute: number): string =>
  `${String(Math.floor(minute / 60) % 24).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

/** Days with rollup data, the first-week arc's day count. */
export function dayNumber(firstDay: DayKey, today: DayKey): number {
  let n = 1;
  for (let day = firstDay; day < today; day = addDays(day, 1)) n++;
  return n;
}
