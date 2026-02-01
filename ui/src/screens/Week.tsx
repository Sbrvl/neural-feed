import type { DailyRollup } from '@neuralfeed/core/domain';
import { TOPIC_IDS, TOPICS } from '@neuralfeed/core/taxonomy';
import { addDays, type DayKey } from '@neuralfeed/core/time';
import { BarList, ModeBar, ShareBar } from '../charts/bars';
import { feedDay } from '../charts/daytime';
import { WeekStrips, type WeekDay } from '../charts/strips';
import { Sparkline } from '../charts/time';
import { WEEKDAYS } from '../charts/useWidth';
import { useData } from '../data';
import { duration, durationDelta, durationSpoken, share, shareDelta, type Delta } from '../format';
import { MODE_INFO, MODES, isActiveMode, modeColor, spanMs, type DaySpan } from '../modes';
import { LinkButton } from '../primitives/Button';
import { LockedTile, Tile } from '../primitives/Card';
import { Definition } from '../primitives/Definition';
import { DeltaTag, Figure } from '../primitives/Figure';
import { Segmented } from '../primitives/Segmented';
import { DEFINITIONS, FEED_INSIGHT_DAY } from '../dashboard/copy';
import {
  dayLabel,
  dayNumber,
  feedRollups,
  forDay,
  isoWeek,
  localTime,
  metrics,
  rangeLabel,
  shortDate,
  siteTimes,
  sourceShares,
  summarise,
  totals,
  weekDays,
} from '../dashboard/model';
import {
  CoverageTag,
  Crumbs,
  ModeLegend,
  MoreLink,
  PageHeader,
  PlaceMark,
  SectionHead,
  SpanRow,
  WeekActions,
} from '../dashboard/parts';
import { href, navigate, useRoute } from '../dashboard/router';
import { Loaded } from '../dashboard/states';
import { loadWeek, type WeekData } from './week-data';

export type WeekDrill = 'modes' | 'focus' | 'topics' | 'weeks';
const DRILLS: readonly { id: WeekDrill; label: string }[] = [
  { id: 'modes', label: 'Modes' },
  { id: 'focus', label: 'Focus blocks' },
  { id: 'topics', label: 'Topics' },
  { id: 'weeks', label: 'Four weeks' },
];
const isDrill = (s: string | undefined): s is WeekDrill => DRILLS.some((d) => d.id === s);

export default function WeekScreen() {
  const route = useRoute();
  const param = route.query.get('w');
  const drill = route.path[1];
  const state = useData(`week:${param ?? ''}`, (source) => loadWeek(source, param));
  return (
    <Loaded state={state} label="Loading this week">
      {(data) => (isDrill(drill) ? <Drill id={drill} data={data} /> : <WeekView data={data} />)}
    </Loaded>
  );
}

const countDelta = (now: number, before: number, unit: string, units: string): Delta => {
  const d = Math.round(now) - Math.round(before);
  if (d === 0) return { direction: 'flat', amount: 'same', spoken: 'Same as the week before' };
  const abs = Math.abs(d);
  const word = abs === 1 ? unit : units;
  return {
    direction: d > 0 ? 'up' : 'down',
    amount: `${String(abs)} ${word}`,
    spoken: `${String(abs)} ${word} ${d > 0 ? 'more' : 'fewer'} than the week before`,
  };
};

const maxIndex = (xs: readonly (number | null)[]) => {
  const top = Math.max(0, ...xs.map((x) => x ?? 0));
  return top > 0 ? xs.indexOf(top) : -1;
};

/** A null metric reads as an en dash, never as 0. */
const dash = <T,>(v: T | null, format: (v: T) => string) => (v === null ? '–' : format(v));

/** A comparison only when both weeks have the number. */
const both = <R,>(now: number | null, before: number | null, f: (a: number, b: number) => R) =>
  now === null || before === null ? undefined : f(now, before);

/** The week's days as strips, Monday first; days not yet begun are empty rows. */
function weekStrips(data: WeekData): WeekDay[] {
  return weekDays(data.start).map((day) => ({
    day: feedDay(day, data.settings.timeZone),
    spans: data.spans.get(day) ?? [],
  }));
}

/** Per day of the week, Monday first: a number from that day's rollups. */
const perDay = (data: WeekData, pick: (rollups: DailyRollup[]) => number | null) =>
  weekDays(data.start).map((day) => pick(forDay(data.week, day)));

/** The week's headline numbers from its rollups. */
function figures(rollups: readonly DailyRollup[]) {
  const all = metrics(rollups);
  const feeds = feedRollups(rollups);
  const t = totals(rollups);
  return {
    active: all.active_share,
    focusBlocks: all.focus_blocks,
    switches: all.switches_per_hour === null ? null : Math.round(all.switches_per_hour),
    chosen: metrics(feeds).chosen_for_you,
    afterBedtime: all.after_bedtime,
    attended: t.attendedMs,
    byMode: t.msByMode,
    feedMs: totals(feeds).attendedMs,
    sources: sourceShares(totals(feeds).msBySource),
  };
}

function WeekView({ data }: { data: WeekData }) {
  const { settings, live, start } = data;
  if (!data.week.some((r) => r.attendedMs > 0) && !data.previousWeeks.some((w) => w.length > 0))
    return <EmptyWeek data={data} />;
  const firstDay = settings.firstDay;
  if (firstDay && firstDay >= start && dayNumber(firstDay, live.day) <= 7)
    return <FirstWeek data={data} firstDay={firstDay} />;
  return live.day <= addDays(start, 6) ? <WeekSoFar data={data} /> : <Readout data={data} />;
}

/** Previous and next weeks as routes; there is no next week after this one. */
function stepper(data: WeekData) {
  const current = data.live.day <= addDays(data.start, 6);
  return {
    prev: `/week?w=${addDays(data.start, -7)}`,
    next: current ? undefined : `/week?w=${addDays(data.start, 7)}`,
  };
}

/** A full week's readout, compared with the week before. */
function Readout({ data }: { data: WeekData }) {
  const { start, end, settings, readout } = data;
  const now = figures(data.week);
  const before = figures(data.previousWeeks[0] ?? []);
  const trend = [...data.previousWeeks]
    .reverse()
    .filter((w) => w.length > 0)
    .map((w) => figures(w).active ?? 0)
    .concat(now.active ?? 0);
  const trendLabels = Array.from({ length: trend.length }, (_, i) =>
    shortDate(addDays(start, -7 * (trend.length - 1 - i))),
  );
  // Days without data are gaps, not zeros.
  const dailyFocus = perDay(data, (r) => metrics(r).focus_blocks);
  const dailyBedtime = perDay(data, (r) => metrics(r).after_bedtime);
  const dailyChosen = perDay(data, (r) => metrics(feedRollups(r)).chosen_for_you);
  const dailySwitches = perDay(data, (r) => {
    const v = metrics(r).switches_per_hour;
    return v === null ? null : Math.round(v);
  });
  const sites = siteTimes([...data.spans.values()].flat()).slice(0, 6);
  return (
    <div className="page">
      <PageHeader
        eyebrow={`Week ${String(isoWeek(start))} · compared with ${rangeLabel(addDays(start, -7), addDays(start, -1))}`}
        title={rangeLabel(start, end)}
        actions={<WeekActions {...stepper(data)} />}
      />
      <section className="hero hero-week" aria-labelledby="week-sentence">
        <div className="hero-figure">
          <p className="metric-label">
            <span>Active share</span>
            <Definition term="Active share">{DEFINITIONS.active}</Definition>
            <CoverageTag coverage={settings.coverage} />
          </p>
          <Figure value={dash(now.active, share)} size="display" />
          <DeltaTag
            delta={before.attended ? (both(now.active, before.active, shareDelta) ?? null) : null}
          />
        </div>
        <div className="hero-side">
          <p id="week-sentence" className="hero-sentence">
            {readout.sentence}
          </p>
          {trend.length > 1 && (
            <div className="hero-trend">
              <Sparkline values={trend} labels={trendLabels} />
              <p className="hero-trend-caption">
                <span>Active share, week by week</span>
                <span>
                  {trendLabels[0]} – {shortDate(end)}
                </span>
              </p>
            </div>
          )}
        </div>
        <div className="hero-strip">
          <p className="hero-onscreen">
            <span>
              <strong>{duration(now.attended)}</strong> on screen{' '}
              <Definition term="On screen">{DEFINITIONS.onScreen}</Definition>
            </span>
            {before.attended > 0 && (
              <DeltaTag delta={durationDelta(now.attended, before.attended)} />
            )}
          </p>
          <ModeBar msByMode={now.byMode} />
        </div>
      </section>

      <section className="tiles tiles-4" aria-label="More numbers">
        <Tile
          label="Focus blocks"
          definition={DEFINITIONS.focus}
          value={dash(now.focusBlocks, String)}
          delta={both(now.focusBlocks, before.focusBlocks, (a, b) =>
            countDelta(a, b, 'block', 'blocks'),
          )}
          days={dailyFocus}
          format={(v) => `${String(v)} blocks`}
          highlight={maxIndex(dailyFocus)}
          href={href('/week/focus')}
        />
        <Tile
          label="Switches per hour"
          definition={DEFINITIONS.switches}
          value={dash(now.switches, String)}
          delta={both(now.switches, before.switches, (a, b) =>
            countDelta(a, b, 'switch', 'switches'),
          )}
          days={dailySwitches}
          format={(v) => `${String(v)} an hour`}
        />
        <Tile
          label="Chosen for you"
          tag="Feeds"
          definition={DEFINITIONS.chosen}
          value={now.chosen === null ? '–' : share(now.chosen)}
          delta={
            now.chosen !== null && before.chosen !== null
              ? shareDelta(now.chosen, before.chosen)
              : null
          }
          days={dailyChosen}
          format={share}
          href={href('/feeds')}
        />
        <Tile
          label="After bedtime"
          definition={DEFINITIONS.bedtime}
          value={dash(now.afterBedtime, duration)}
          valueLabel={now.afterBedtime === null ? 'No data' : durationSpoken(now.afterBedtime)}
          delta={both(now.afterBedtime, before.afterBedtime, durationDelta)}
          days={dailyBedtime}
          format={duration}
          highlight={maxIndex(dailyBedtime)}
          href={href('/feeds/hours')}
        />
      </section>

      <DayByDay data={data} />

      <div className="split">
        <section className="section" aria-labelledby="feeds-title">
          <SectionHead
            id="feeds-title"
            title="Feeds"
            action={<MoreLink to="/feeds">All feeds</MoreLink>}
          />
          <div className="panel panel-feeds">
            <div className="feeds-figures">
              <div>
                <p className="metric-label">
                  <span>Feed time</span>
                  <Definition term="Feed time">{DEFINITIONS.feedTime}</Definition>
                </p>
                <Figure value={duration(now.feedMs)} size="title" />
                <DeltaTag delta={durationDelta(now.feedMs, before.feedMs)} />
              </div>
              <div>
                <p className="metric-label">
                  <span>Chosen for you</span>
                  <Definition term="Chosen for you">{DEFINITIONS.chosen}</Definition>
                </p>
                <Figure value={now.chosen === null ? '–' : share(now.chosen)} size="title" />
                <DeltaTag
                  delta={
                    now.chosen !== null && before.chosen !== null
                      ? shareDelta(now.chosen, before.chosen)
                      : null
                  }
                />
              </div>
            </div>
            <ShareBar
              chosen={now.sources.chosen}
              sponsored={now.sources.sponsored}
              unknown={now.sources.unknown}
              size="md"
            />
          </div>
        </section>

        <section className="section" aria-labelledby="sites-title">
          <SectionHead
            id="sites-title"
            title="Top sites"
            action={<MoreLink to="/sites">All sites</MoreLink>}
          />
          <div className="panel">
            <ol className="site-mini">
              {sites.map((s) => (
                <li key={s.site}>
                  <PlaceMark site={s.site} category={s.category} size={20} />
                  <span className="site-mini-domain">{s.site}</span>
                  <span className="site-mini-modes" aria-hidden="true">
                    {MODES.filter((m) => s.modes[m]).map((m) => (
                      <span key={m} style={{ flexGrow: s.modes[m], background: modeColor(m) }} />
                    ))}
                  </span>
                  <span className="site-mini-min num">{duration(s.ms)}</span>
                </li>
              ))}
            </ol>
          </div>
        </section>
      </div>
    </div>
  );
}

function DayByDay({ data, sub }: { data: WeekData; sub?: string }) {
  return (
    <section className="section" aria-labelledby="days-title">
      <SectionHead
        id="days-title"
        title="Day by day"
        sub={
          sub ??
          `08:00 to 04:00. The dotted line is your ${localTime(data.settings.bedtimeMinute)} bedtime.`
        }
        action={<MoreLink to="/week/modes">Modes</MoreLink>}
      />
      <div className="panel">
        <WeekStrips days={weekStrips(data)} bedtimeMinute={data.settings.bedtimeMinute} />
        <ModeLegend />
      </div>
    </section>
  );
}

/** The week in progress: Monday to now, against the same days last week. */
function WeekSoFar({ data }: { data: WeekData }) {
  const { start, live, settings, readout } = data;
  const elapsed = weekDays(start).filter((d) => d < live.day).length;
  const lastWeek = data.previousWeeks[0] ?? [];
  const sameDays = lastWeek.filter((r) => r.day < addDays(start, -7 + elapsed));
  const now = figures(data.week);
  const before = figures(sameDays);
  const vs =
    elapsed === 0 ? 'vs last Monday' : `vs Mon to ${WEEKDAYS[elapsed - 1] ?? ''} last week`;
  const earlier = (v: string) => `${v} on the same days last week`;
  return (
    <div className="page">
      <PageHeader
        eyebrow={`This week · Week ${String(isoWeek(start))} · Monday to today`}
        title={rangeLabel(start, addDays(start, 6))}
        actions={<WeekActions {...stepper(data)} />}
      />
      <section className="hero" aria-labelledby="sofar-sentence">
        <div className="hero-figure">
          <p className="metric-label">
            <span>Active share so far</span>
            <Definition term="Active share">{DEFINITIONS.active}</Definition>
            <CoverageTag coverage={settings.coverage} />
          </p>
          <Figure value={dash(now.active, share)} size="display" />
          <DeltaTag
            delta={before.attended ? (both(now.active, before.active, shareDelta) ?? null) : null}
            context={vs}
          />
        </div>
        <div className="hero-side">
          <p id="sofar-sentence" className="hero-sentence">
            {readout.sentence}
          </p>
        </div>
      </section>
      <section className="panel" aria-label="Time by mode so far">
        <ModeBar msByMode={now.byMode} />
      </section>
      <section className="tiles tiles-4" aria-label="More numbers so far">
        <Tile
          label="Focus blocks"
          definition={DEFINITIONS.focus}
          value={dash(now.focusBlocks, String)}
          note={earlier(dash(before.focusBlocks, String))}
          href={href('/week/focus')}
        />
        <Tile
          label="Switches per hour"
          definition={DEFINITIONS.switches}
          value={dash(now.switches, String)}
          note={earlier(dash(before.switches, String))}
        />
        <Tile
          label="Chosen for you"
          tag="Feeds"
          definition={DEFINITIONS.chosen}
          value={now.chosen === null ? '–' : share(now.chosen)}
          note={earlier(before.chosen === null ? 'none' : share(before.chosen))}
          href={href('/feeds')}
        />
        <Tile
          label="After bedtime"
          definition={DEFINITIONS.bedtime}
          value={dash(now.afterBedtime, duration)}
          valueLabel={now.afterBedtime === null ? 'No data' : durationSpoken(now.afterBedtime)}
          note={earlier(dash(before.afterBedtime, duration))}
        />
      </section>
      <DayByDay data={data} sub="08:00 to 04:00. Later days fill in as they come." />
      {lastWeek.length > 0 && (
        <section className="panel goal-suggest week-last" aria-labelledby="last-week-title">
          <div>
            <p className="goal-suggest-eyebrow">
              Last week · Week {isoWeek(addDays(start, -7))} ·{' '}
              {rangeLabel(addDays(start, -7), addDays(start, -1))}
            </p>
            <h2 id="last-week-title" className="goal-suggest-title">
              {dash(figures(lastWeek).active, share)} active,{' '}
              {dash(figures(lastWeek).focusBlocks, String)} focus blocks
            </h2>
          </div>
          <LinkButton href={href(`/week?w=${addDays(start, -7)}`)} icon="arrowRight">
            Last week’s readout
          </LinkButton>
        </section>
      )}
    </div>
  );
}

/** Installed this week: days before install are hatched, and nothing is compared yet. */
function FirstWeek({ data, firstDay }: { data: WeekData; firstDay: DayKey }) {
  const { start, live, settings } = data;
  const now = figures(data.week);
  const dayN = dayNumber(firstDay, live.day);
  const offset = weekDays(start).indexOf(firstDay);
  const days = weekDays(start).filter((d) => d >= firstDay && d <= live.day);
  const best = days.reduce<{ day: DayKey; blocks: number; ms: number } | null>((acc, day) => {
    const s = summarise(data.spans.get(day) ?? []);
    return !acc || s.focus.length > acc.blocks
      ? { day, blocks: s.focus.length, ms: s.focusMs }
      : acc;
  }, null);
  return (
    <div className="page">
      <PageHeader
        eyebrow={`Your first week · day ${String(dayN)} of 7`}
        title={rangeLabel(start, addDays(start, 6))}
        actions={<WeekActions share={false} />}
      />
      <section className="hero" aria-labelledby="first-sentence">
        <div className="hero-figure">
          <p className="metric-label">
            <span>Active share since {dayLabel(firstDay).split(' ')[0]}</span>
            <Definition term="Active share">{DEFINITIONS.active}</Definition>
            <CoverageTag coverage={settings.coverage} />
          </p>
          <Figure value={dash(now.active, share)} size="display" />
          <DeltaTag delta={null} />
        </div>
        <div className="hero-side">
          <p id="first-sentence" className="hero-sentence">
            {best && best.blocks > 0
              ? `${best.day === live.day ? 'Today' : (dayLabel(best.day).split(' ')[0] ?? '')} had the most focus so far: ${String(best.blocks)} ${best.blocks === 1 ? 'block' : 'blocks'}, ${duration(best.ms)}. Comparisons start once a full week is in.`
              : 'No focus blocks yet. Comparisons start once a full week is in.'}
          </p>
        </div>
      </section>
      <section className="panel" aria-label="Time by mode">
        <ModeBar msByMode={now.byMode} />
      </section>
      <section className="tiles tiles-4" aria-label="More numbers">
        <Tile
          label="Focus blocks"
          definition={DEFINITIONS.focus}
          value={dash(now.focusBlocks, String)}
          delta={null}
        />
        <Tile
          label="Switches per hour"
          definition={DEFINITIONS.switches}
          value={dash(now.switches, String)}
          delta={null}
        />
        {dayN < FEED_INSIGHT_DAY ? (
          <LockedTile
            label="Chosen for you"
            day={FEED_INSIGHT_DAY}
            note="Arrives with the first feed insight."
          />
        ) : (
          <Tile
            label="Chosen for you"
            tag="Feeds"
            definition={DEFINITIONS.chosen}
            value={now.chosen === null ? '–' : share(now.chosen)}
            delta={null}
          />
        )}
        <Tile
          label="After bedtime"
          definition={DEFINITIONS.bedtime}
          value={dash(now.afterBedtime, duration)}
          valueLabel={now.afterBedtime === null ? 'No data' : durationSpoken(now.afterBedtime)}
          delta={null}
        />
      </section>
      <section className="section" aria-labelledby="days-first">
        <SectionHead
          id="days-first"
          title="Day by day"
          sub={
            offset > 0
              ? `Installed on ${dayLabel(firstDay)}. Earlier days have nothing to show.`
              : undefined
          }
        />
        <div className="panel">
          <WeekStrips
            days={weekStrips(data)}
            notInstalled={Math.max(0, offset)}
            bedtimeMinute={settings.bedtimeMinute}
          />
          <ModeLegend />
        </div>
      </section>
      <section className="panel" aria-label="What happens next">
        <ol className="timeline">
          <li className="is-done">
            <span className="timeline-dot" aria-hidden="true" />
            <span className="timeline-title">Totals</span>
            <span className="timeline-sub">Now: where your time went, by mode</span>
          </li>
          <li>
            <span className="timeline-dot" aria-hidden="true" />
            <span className="timeline-title">Comparisons</span>
            <span className="timeline-sub">From Monday: this week against last</span>
          </li>
        </ol>
      </section>
    </div>
  );
}

function EmptyWeek({ data }: { data: WeekData }) {
  const day = feedDay(data.live.day, data.settings.timeZone);
  const empty = weekDays(data.start).map(() => ({ day, spans: [] as DaySpan[] }));
  return (
    <div className="page">
      <PageHeader
        eyebrow={`Week ${String(isoWeek(data.start))}`}
        title={rangeLabel(data.start, addDays(data.start, 6))}
      />
      <section className="empty-week" aria-labelledby="empty-title">
        <div className="empty-week-ghost" aria-hidden="true">
          <WeekStrips days={empty} interactive={false} />
        </div>
        <div className="empty-week-card">
          <p className="goal-suggest-eyebrow">Recording · on this device</p>
          <h2 id="empty-title" className="empty-title">
            Your first readout is on its way
          </h2>
          <p className="empty-body">Browse as usual; Today fills in first, then this week.</p>
          <div className="empty-action">
            <LinkButton href={href('/today')} variant="primary">
              Open Today
            </LinkButton>
            <LinkButton href={href('/settings')} variant="quiet">
              What NeuralFeed stores
            </LinkButton>
          </div>
        </div>
      </section>
    </div>
  );
}

/* ---------- Drill-downs ---------- */

const ptsDelta = (now: number, before: number) => {
  const d = Math.round(now * 100) - Math.round(before * 100);
  return d === 0
    ? 'same'
    : `${d > 0 ? '+' : '−'}${String(Math.abs(d))} ${Math.abs(d) === 1 ? 'pt' : 'pts'}`;
};

function Drill({ id, data }: { id: WeekDrill; data: WeekData }) {
  const current = DRILLS.find((x) => x.id === id) ?? DRILLS[0];
  return (
    <div className="page">
      <Crumbs
        parent={`Week ${String(isoWeek(data.start))}`}
        to="/week"
        current={current?.label ?? ''}
      />
      <PageHeader
        title={current?.label ?? ''}
        sub={`${rangeLabel(data.start, data.end)}, compared with the week before.`}
      />
      <div className="drill-tabs">
        <Segmented
          label="Drill-down"
          value={id}
          onChange={(v) => {
            navigate(`/week/${v}`);
          }}
          options={DRILLS.map((x) => ({ value: x.id, label: x.label }))}
        />
      </div>
      {id === 'modes' && <ModesDrill data={data} />}
      {id === 'focus' && <FocusDrill data={data} />}
      {id === 'topics' && <TopicsDrill data={data} />}
      {id === 'weeks' && <WeeksDrill data={data} />}
    </div>
  );
}

function ModesDrill({ data }: { data: WeekData }) {
  const now = totals(data.week);
  const before = totals(data.previousWeeks[0] ?? []);
  const nowTotal = MODES.reduce((a, m) => a + now.msByMode[m], 0) || 1;
  const beforeTotal = MODES.reduce((a, m) => a + before.msByMode[m], 0);
  return (
    <div className="drill-grid drill-grid-8-4">
      <div className="panel">
        <h2 className="panel-title">Share of time on screen</h2>
        <BarList
          label="Modes this week, with last week marked"
          delta={beforeTotal ? ptsDelta : undefined}
          rows={MODES.map((m) => ({
            key: m,
            label: (
              <span className="barlist-label-swatch">
                <span className="swatch" style={{ background: modeColor(m) }} />
                {MODE_INFO[m].name}
                {isActiveMode(m) && <span className="metric-tag">Active</span>}
              </span>
            ),
            value: now.msByMode[m] / nowTotal,
            ...(beforeTotal ? { previous: before.msByMode[m] / beforeTotal } : {}),
          }))}
        />
        {beforeTotal > 0 && (
          <p className="panel-foot legend-inline">
            <span className="prev-key" aria-hidden="true" /> Last week
          </p>
        )}
      </div>
      <div className="panel panel-quiet">
        <h2 className="panel-title">How each mode is measured</h2>
        <dl className="defs defs-compact">
          {MODES.map((m) => (
            <div key={m} className="defs-row">
              <dt>{MODE_INFO[m].name}</dt>
              <dd>{MODE_INFO[m].definition}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

function FocusDrill({ data }: { data: WeekData }) {
  const tz = data.settings.timeZone;
  const blocks = weekDays(data.start)
    .flatMap((day, d) => summarise(data.spans.get(day) ?? []).focus.map((s) => ({ ...s, d })))
    .sort((a, b) => spanMs(b) - spanMs(a));
  const now = figures(data.week);
  const before = figures(data.previousWeeks[0] ?? []);
  const longest = blocks[0];
  const focusMs = blocks.reduce((a, b) => a + spanMs(b), 0);
  return (
    <div className="drill">
      <div className="tiles tiles-3">
        <Tile
          label="Focus blocks"
          definition={DEFINITIONS.focus}
          value={dash(now.focusBlocks, String)}
          delta={both(now.focusBlocks, before.focusBlocks, (a, b) =>
            countDelta(a, b, 'block', 'blocks'),
          )}
        />
        <Tile
          label="Time in focus blocks"
          definition="Total length of all focus blocks this week."
          value={duration(focusMs)}
        />
        <Tile
          label="Longest"
          definition="Your longest focus block this week."
          value={longest ? duration(spanMs(longest)) : '–'}
          note={longest ? `${WEEKDAYS[longest.d] ?? ''} on ${longest.site}` : undefined}
        />
      </div>
      {blocks.length > 0 ? (
        <div className="panel panel-flush">
          <ol className="spans spans-days">
            {blocks.slice(0, 12).map((b) => (
              <li key={`${String(b.d)}-${String(b.start)}`} className="spans-day-row">
                <span className="spans-day">{WEEKDAYS[b.d]}</span>
                <ol className="spans spans-inner">
                  <SpanRow span={b} timeZone={tz} hideFocusTag />
                </ol>
              </li>
            ))}
          </ol>
        </div>
      ) : (
        <p className="prose">No focus blocks this week yet.</p>
      )}
      <p className="panel-foot">
        {blocks.length > 12 ? `Showing the 12 longest of ${String(blocks.length)}. ` : ''}Only
        creating, deep reading and learning count as focus blocks.
      </p>
    </div>
  );
}

const TOPIC_TOKENS = ['--topic-1', '--topic-2', '--topic-3', '--topic-4', '--topic-5'];

function TopicsDrill({ data }: { data: WeekData }) {
  const topicShares = (rollups: readonly DailyRollup[]) => {
    const ms = totals(rollups).msByTopic;
    const classified = TOPIC_IDS.reduce((a, id) => a + (ms[id] ?? 0), 0);
    const all = Object.values(ms).reduce((a, b) => a + b, 0);
    return { ms, classified, all };
  };
  const now = topicShares(data.week);
  const before = topicShares(data.previousWeeks[0] ?? []);
  const ranked = TOPIC_IDS.filter((id) => (now.ms[id] ?? 0) > 0).sort(
    (a, b) => (now.ms[b] ?? 0) - (now.ms[a] ?? 0),
  );
  const top = ranked.slice(0, 5);
  const rest = ranked.slice(5);
  const restMs = rest.reduce((a, id) => a + (now.ms[id] ?? 0), 0);
  const restBefore = rest.reduce((a, id) => a + (before.ms[id] ?? 0), 0);
  const rows = [
    ...top.map((id, i) => ({
      key: id,
      label: (
        <span className="barlist-label-swatch">
          <span
            className="swatch"
            style={{ background: `var(${TOPIC_TOKENS[i] ?? '--topic-other'})` }}
          />
          {TOPICS[id].label}
        </span>
      ),
      value: (now.ms[id] ?? 0) / (now.classified || 1),
      ...(before.classified ? { previous: (before.ms[id] ?? 0) / before.classified } : {}),
    })),
    ...(restMs > 0
      ? [
          {
            key: 'other',
            label: (
              <span className="barlist-label-swatch">
                <span className="swatch" style={{ background: 'var(--topic-other)' }} />
                Other
              </span>
            ),
            value: restMs / (now.classified || 1),
            ...(before.classified ? { previous: restBefore / before.classified } : {}),
          },
        ]
      : []),
  ];
  return (
    <div className="drill-grid drill-grid-8-4">
      <div className="panel">
        <h2 className="panel-title">Share of classified time</h2>
        {rows.length > 0 ? (
          <BarList
            label="Topics this week, with last week marked"
            delta={before.classified ? ptsDelta : undefined}
            rows={rows}
          />
        ) : (
          <p className="prose">No classified time this week yet.</p>
        )}
      </div>
      <div className="panel panel-quiet">
        <h2 className="panel-title">How topics are found</h2>
        <p className="prose">
          Text on the page is read in memory on your device, matched to one of {TOPIC_IDS.length}{' '}
          topics, and dropped. Only the topic is kept.
        </p>
        <p className="prose">
          <strong className="em">
            {share(now.all ? 1 - now.classified / now.all : 0)} unclassified.
          </strong>{' '}
          Pages with too little text, or not in English, aren’t classified yet.
        </p>
        {rest.length > 0 && (
          <p className="prose">
            <strong className="em">Other</strong> groups {rest.length} topics:{' '}
            {rest.map((id) => TOPICS[id].label.toLowerCase()).join(', ')}.
          </p>
        )}
      </div>
    </div>
  );
}

/** Four weeks side by side, with this one last. */
function WeeksDrill({ data }: { data: WeekData }) {
  const weeks = [...data.previousWeeks.slice(0, 3)].reverse().concat([data.week]);
  const starts = weeks.map((_, i) => addDays(data.start, -7 * (weeks.length - 1 - i)));
  const rows = weeks.map((w) => figures(w));
  const line = (label: string, values: string[]) => (
    <tr key={label}>
      <th scope="row">{label}</th>
      {values.map((v, i) => (
        <td key={starts[i]} className="num">
          {v}
        </td>
      ))}
    </tr>
  );
  return (
    <div className="drill">
      <div className="panel">
        <Sparkline values={rows.map((r) => r.active ?? 0)} labels={starts.map(shortDate)} />
      </div>
      <div className="panel panel-flush">
        <table className="sessions thennow-table">
          <caption className="visually-hidden">The last four weeks</caption>
          <thead>
            <tr>
              <th scope="col">
                <span className="visually-hidden">Measure</span>
              </th>
              {starts.map((s) => (
                <th key={s} scope="col">
                  Week {isoWeek(s)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {line(
              'Active share',
              rows.map((r) => dash(r.active, share)),
            )}
            {line(
              'Focus blocks',
              rows.map((r) => dash(r.focusBlocks, String)),
            )}
            {line(
              'Switches per hour',
              rows.map((r) => dash(r.switches, String)),
            )}
            {line(
              'Chosen for you',
              rows.map((r) => (r.chosen === null ? '–' : share(r.chosen))),
            )}
            {line(
              'After bedtime',
              rows.map((r) => dash(r.afterBedtime, duration)),
            )}
            {line(
              'On screen',
              rows.map((r) => duration(r.attended)),
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
