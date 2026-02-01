import { lazy, Suspense } from 'react';
import type { DailyRollup } from '@neuralfeed/core/domain';
import { addDays, type DayKey } from '@neuralfeed/core/time';
import { ModeBar, ShareBar } from '../charts/bars';
import { feedDay } from '../charts/daytime';
import { WeekStrips, type WeekDay } from '../charts/strips';
import { Sparkline } from '../charts/time';
import { WEEKDAYS } from '../charts/useWidth';
import { useData } from '../data';
import { duration, durationDelta, durationSpoken, share, shareDelta } from '../format';
import { MODES, modeColor, type DaySpan } from '../modes';
import { LinkButton } from '../primitives/Button';
import { LockedTile, Tile } from '../primitives/Card';
import { Definition } from '../primitives/Definition';
import { DeltaTag, Figure } from '../primitives/Figure';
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
  summarise,
  weekDays,
} from '../dashboard/model';
import {
  CoverageTag,
  ModeLegend,
  MoreLink,
  PageHeader,
  PlaceMark,
  SectionHead,
  WeekActions,
} from '../dashboard/parts';
import { placeLabel } from '../dashboard/labels';
import { href, useRoute } from '../dashboard/router';
import { Loaded, PageSkeleton } from '../dashboard/states';
import {
  both,
  countDelta,
  dash,
  DRILLS,
  figures,
  loadWeek,
  type WeekData,
  type WeekDrill,
} from './week-data';

const Drill = lazy(() => import('./WeekDrills'));

const isDrill = (s: string | undefined): s is WeekDrill => DRILLS.some((d) => d.id === s);

export default function WeekScreen() {
  const route = useRoute();
  const param = route.query.get('w');
  const drill = route.path[1];
  const state = useData(`week:${param ?? ''}`, (source) => loadWeek(source, param));
  return (
    <Loaded state={state} label="Loading this week">
      {(data) =>
        isDrill(drill) ? (
          <Suspense fallback={<PageSkeleton label="Loading this week" />}>
            <Drill id={drill} data={data} />
          </Suspense>
        ) : (
          <WeekView data={data} />
        )
      }
    </Loaded>
  );
}

const maxIndex = (xs: readonly (number | null)[]) => {
  const top = Math.max(0, ...xs.map((x) => x ?? 0));
  return top > 0 ? xs.indexOf(top) : -1;
};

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
  const sites = data.sites.slice(0, 6);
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
                  <PlaceMark site={s.site} category={s.category} bundleId={s.bundleId} size={20} />
                  <span className="site-mini-domain">{placeLabel(s).name}</span>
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
