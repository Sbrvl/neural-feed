import { useState, type ReactNode } from 'react';
import {
  DAYWEEK, WEEK, WEEK_DAYS, MODES, LAST_WEEK_MODES, SUGGESTED_GOAL, FIRST_WEEK, SITES, TOPICS, LAST_WEEK_TOPICS,
  UNCLASSIFIED_SHARE, OTHER_TOPICS, DAYS, modeColor, summarise, FOCUS_EFFECTS, FOCUS_WEEK, DAILY, TREND_LABELS, EFFECT_NOTE,
  FIRST_WEEK_DAYS, FIRST_WEEK_OFFSET, busiestDay, modePercents } from '../data';
import { SiteIcon, PlatformMark } from '../logos';
import { minutes, minutesSpoken, percent, minutesDelta, shareDelta, type Delta } from '../format';
import { href, navigate } from '../router';
import { Icon } from '../icons';
import { Button, LinkButton, Figure, DeltaTag, Definition, Segmented, Skeleton, Notice, useToast } from '../ui';
import { ModeBar, WeekStrips, Trend, ShareBar, BarList } from '../charts';
import { PageHeader, WeekActions, SectionHead, Tile, DEFINITIONS, MoreLink, ScopeTag } from './shared';
import { useScopeData } from '../scope';
import { SpanRow, LockedTile, FEED_INSIGHT_DAY } from './Today';

export type WeekDrill = 'modes' | 'focus' | 'topics';
export type ViewState = 'normal' | 'first-week' | 'empty' | 'loading' | 'error' | 'four-weeks';

const countDelta = (now: number, before: number, unit: string, units: string): Delta => {
  const d = now - before;
  if (d === 0) return { direction: 'flat', amount: 'same', spoken: 'Same as the week before' };
  const abs = Math.abs(d);
  return { direction: d > 0 ? 'up' : 'down', amount: abs + ' ' + (abs === 1 ? unit : units), spoken: `${abs} ${abs === 1 ? unit : units} ${d > 0 ? 'more' : 'fewer'} than the week before` };
};

const maxIndex = (xs: number[]) => xs.indexOf(Math.max(...xs));

/** `past`: Week 50, last week's full readout. Without it the week in progress is shown, the default. */
export function WeekView({ drill, state, past = false }: { drill: WeekDrill | null; state: ViewState; past?: boolean }) {
  if (drill) return <Drill id={drill} />;
  if (state === 'normal' && !past) return <WeekSoFar />;
  if (state === 'empty') return <EmptyWeek />;
  if (state === 'loading') return <LoadingWeek />;
  if (state === 'error') return <ErrorWeek />;
  if (state === 'first-week') return <FirstWeek />;
  return <Readout monthMark={state === 'four-weeks'} />;
}

function Readout({ monthMark = false, asOf, notice }: { monthMark?: boolean; asOf?: string; notice?: ReactNode }) {
  const toast = useToast();
  const [goal, setGoal] = useState<'open' | 'set' | 'dismissed'>('open');
  const { weekDays, dayweek } = useScopeData();
  const daily = weekDays.map((d) => summarise(d));
  const feedMinutes = WEEK.feedMinutes;
  const effect = FOCUS_EFFECTS[0]!;
  return (
    <div className="page">
      {notice}
      <PageHeader eyebrow={`Last week · Week ${WEEK.number} · compared with ${WEEK.previousLabel}`} title={WEEK.label} badge={asOf} actions={<WeekActions next="/week" />} />

      {monthMark && <ThenVsNow dayweek={dayweek} />}

      <section className="hero hero-week" aria-labelledby="week-sentence">
        <div className="hero-figure">
          <p className="metric-label">
            <span>Active share</span>
            <Definition term="Active share">{DEFINITIONS.active}</Definition>
            <ScopeTag />
          </p>
          <Figure value={percent(dayweek.active)} size="display" />
          <DeltaTag delta={shareDelta(dayweek.active, dayweek.lastActive)} />
        </div>
        <div className="hero-side">
          <p id="week-sentence" className="hero-sentence">
            {dayweek.sentence}
          </p>
          <div className="hero-trend">
            <Trend values={dayweek.trend} labels={TREND_LABELS} />
            <p className="hero-trend-caption">
              <span>Active share, since you started</span>
              <span>
                {TREND_LABELS[0]} – 13 Dec
              </span>
            </p>
          </div>
        </div>
        <div className="hero-strip">
          <p className="hero-onscreen">
            <span>
              <strong>{minutes(dayweek.attended)}</strong> on screen <Definition term="On screen">{DEFINITIONS.onScreen}</Definition>
            </span>
            <DeltaTag delta={minutesDelta(dayweek.attended, dayweek.lastAttended)} />
          </p>
          <ModeBar minutesByMode={dayweek.modes} />
        </div>
      </section>

      <section className="tiles tiles-4" aria-label="More numbers">
        <Tile
          label="Focus blocks"
          def={DEFINITIONS.focus}
          value={String(dayweek.focusBlocks)}
          delta={countDelta(dayweek.focusBlocks, dayweek.lastFocusBlocks, 'block', 'blocks')}
          days={daily.map((d) => d.focusBlocks)}
          format={(v) => v + ' blocks'}
          highlight={dayweek.bestDay}
          to="/week/focus"
        />
        <Tile
          label="Switches per hour"
          def={DEFINITIONS.switches}
          value={String(dayweek.switchesPerHour)}
          delta={countDelta(dayweek.switchesPerHour, dayweek.lastSwitchesPerHour, 'switch', 'switches')}
          days={dayweek.switchesByDay}
          format={(v) => v + ' an hour'}
          to="/week/focus"
        />
        <Tile
          label="Chosen for you"
          tag="Feeds"
          def={DEFINITIONS.chosen}
          value={percent(WEEK.chosen)}
          delta={shareDelta(WEEK.chosen, WEEK.lastWeekChosen)}
          days={DAILY.chosen}
          format={percent}
          to="/feeds"
        />
        <Tile
          label="After bedtime"
          def={DEFINITIONS.bedtime}
          value={minutes(WEEK.afterBedtime)}
          valueLabel={minutesSpoken(WEEK.afterBedtime)}
          delta={minutesDelta(WEEK.afterBedtime, WEEK.lastWeekAfterBedtime)}
          days={DAILY.afterBedtime}
          format={minutes}
          highlight={maxIndex(DAILY.afterBedtime)}
          to="/feeds/hours"
        />
      </section>

      {goal !== 'dismissed' && (
        <section className={`goal-suggest${goal === 'set' ? ' is-set' : ''}`} aria-label="Suggested goal">
          <span className="goal-suggest-icon" aria-hidden="true">
            <Icon name={goal === 'set' ? 'check' : 'target'} />
          </span>
          <div className="goal-suggest-text">
            <p className="goal-suggest-eyebrow">{goal === 'set' ? 'Goal set for next week' : 'One goal you could try'}</p>
            <p className="goal-suggest-title">{SUGGESTED_GOAL.title}</p>
            <p className="goal-suggest-why">{SUGGESTED_GOAL.why}</p>
          </div>
          <div className="goal-suggest-actions">
            {goal === 'open' ? (
              <>
                <Button variant="quiet" onClick={() => setGoal('dismissed')}>
                  Not now
                </Button>
                <Button
                  onClick={() => {
                    setGoal('set');
                    toast({ text: 'Goal set. Progress shows in the popup.', action: { label: 'Undo', run: () => setGoal('open') } });
                  }}
                >
                  Set this goal
                </Button>
              </>
            ) : (
              <LinkButton href={href('/settings')} variant="quiet" iconAfter="arrowRight">
                Edit goals
              </LinkButton>
            )}
          </div>
        </section>
      )}

      <section className="section" aria-labelledby="days-title">
        <SectionHead id="days-title" title="Day by day" sub="08:00 to 04:00. The dotted line is your 23:00 bedtime." action={<MoreLink to="/week/modes">Modes</MoreLink>} />
        <div className="panel">
          <WeekStrips days={weekDays} />
          <ModeLegend />
        </div>
      </section>

      <div className="split">
        <section className="section" aria-labelledby="feeds-title">
          <SectionHead id="feeds-title" title="Feeds and focus" action={<MoreLink to="/feeds">All feeds</MoreLink>} />
          <div className="panel panel-feeds">
            <div className="feeds-figures">
              <div>
                <p className="metric-label">
                  <span>Feed time</span>
                  <Definition term="Feed time">{DEFINITIONS.feedTime}</Definition>
                </p>
                <Figure value={minutes(feedMinutes)} size="title" />
                <DeltaTag delta={minutesDelta(feedMinutes, WEEK.lastWeekFeedMinutes)} />
              </div>
              <div>
                <p className="metric-label">
                  <span>Chosen for you</span>
                  <Definition term="Chosen for you">{DEFINITIONS.chosen}</Definition>
                </p>
                <Figure value={percent(WEEK.chosen)} size="title" />
                <DeltaTag delta={shareDelta(WEEK.chosen, WEEK.lastWeekChosen)} />
              </div>
            </div>
            <ShareBar chosen={WEEK.chosen} sponsored={WEEK.sponsored} unknown={WEEK.unknownSourceShare} size="md" />
            <a className="feeds-insight" href={href('/focus')}>
              <span className="feeds-insight-icon" aria-hidden="true">
                <PlatformMark id={effect.platform} />
              </span>
              <span className="feeds-insight-text">
                {effect.sentence} <span className="muted">{EFFECT_NOTE}</span>
              </span>
              <Icon name="arrowRight" size={14} />
            </a>
            <p className="feeds-focus-line">
              {FOCUS_WEEK.blockedVisits} visits met a rule that week; you opened {FOCUS_WEEK.overrides} for 5 minutes.
            </p>
          </div>
        </section>

        <section className="section" aria-labelledby="sites-title">
          <SectionHead id="sites-title" title="Top sites" action={<MoreLink to="/sites">All sites</MoreLink>} />
          <div className="panel">
            <ol className="site-mini">
              {SITES.slice(0, 6).map((s) => (
                <li key={s.domain}>
                  <SiteIcon domain={s.domain} size={20} />
                  <span className="site-mini-domain">{s.domain}</span>
                  <span className="site-mini-modes" aria-hidden="true">
                    {Object.entries(s.modes).map(([m, v]) => (
                      <span key={m} style={{ flexGrow: v, background: modeColor(m as never) }} />
                    ))}
                  </span>
                  <span className="site-mini-min num">{minutes(s.minutes)}</span>
                </li>
              ))}
            </ol>
          </div>
        </section>
      </div>
    </div>
  );
}

/** Four weeks in: the first full week beside the latest, once. */
function ThenVsNow({ dayweek }: { dayweek: typeof DAYWEEK }) {
  // The same figures as the tiles below, so the table and the tiles can't disagree.
  const then = dayweek.firstWeek;
  const rows: [string, string, string][] = [
    ['Active share', percent(then.active), percent(dayweek.active)],
    ['Focus blocks', String(then.focusBlocks), String(dayweek.focusBlocks)],
    ['Switches per hour', String(then.switchesPerHour), String(dayweek.switchesPerHour)],
    ['Chosen for you', percent(then.chosen), percent(WEEK.chosen)],
  ];
  return (
    <section className="thennow" aria-labelledby="thennow-title">
      <div className="thennow-head">
        <p className="goal-suggest-eyebrow">Four weeks in</p>
        <h2 id="thennow-title" className="thennow-title">
          Then and now
        </h2>
        <p className="thennow-sub">Your first full week beside this one. Shown once; it stays under Week history.</p>
      </div>
      <table className="thennow-table">
        <thead>
          <tr>
            <th scope="col"><span className="visually-hidden">Measure</span></th>
            <th scope="col">Week 47 · 16 – 22 Nov</th>
            <th scope="col">Week {WEEK.number} · {WEEK.label}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([k, a, b]) => (
            <tr key={k}>
              <th scope="row">{k}</th>
              <td className="num" data-label="Week 47">
                {a}
              </td>
              <td className="num" data-label={`Week ${WEEK.number}`}>
                {b}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function ModeLegend() {
  return (
    <ul className="mode-key" aria-label="Modes">
      {MODES.map((m) => (
        <li key={m.id}>
          <span className="swatch" style={{ background: modeColor(m.id) }} />
          {m.label}
        </li>
      ))}
    </ul>
  );
}

/* ---------- Drill-downs ---------- */

const DRILLS: { id: WeekDrill; label: string }[] = [
  { id: 'modes', label: 'Modes' },
  { id: 'focus', label: 'Focus blocks' },
  { id: 'topics', label: 'Topics' },
];

function Drill({ id }: { id: WeekDrill }) {
  const current = DRILLS.find((x) => x.id === id) ?? DRILLS[0]!;
  return (
    <div className="page">
      <nav className="crumbs" aria-label="Breadcrumb">
        <a href={href('/week')}>Week {WEEK.number}</a>
        <Icon name="chevronRight" size={14} />
        <span aria-current="page">{current.label}</span>
      </nav>
      <PageHeader title={current.label} sub={`${WEEK.longLabel}, compared with the week before.`} />
      <div className="drill-tabs">
        <Segmented label="Drill-down" value={id} onChange={(v) => navigate('/week/' + v)} options={DRILLS.map((x) => ({ value: x.id, label: x.label }))} />
      </div>
      {id === 'modes' && <ModesDrill />}
      {id === 'focus' && <FocusDrill />}
      {id === 'topics' && <TopicsDrill />}
    </div>
  );
}

const ptsDelta = shareDelta;

function ModesDrill() {
  // Whole percents by largest remainder, so the active modes' deltas add up to the hero's change.
  const now = modePercents(DAYWEEK.modes);
  const before = modePercents(LAST_WEEK_MODES);
  return (
    <div className="drill-grid drill-grid-8-4">
      <div className="panel">
        <h2 className="panel-title">Share of time on screen</h2>
        <BarList
          label="Modes that week, with the week before marked"
          delta={ptsDelta}
          rows={MODES.map((m) => ({
            key: m.id,
            label: (
              <span className="barlist-label-swatch">
                <span className="swatch" style={{ background: modeColor(m.id) }} />
                {m.label}
                {m.active && <span className="metric-tag">Active</span>}
              </span>
            ),
            value: now[m.id],
            previous: before[m.id],
          }))}
        />
        <p className="panel-foot legend-inline">
          <span className="prev-key" aria-hidden="true" /> The week before
        </p>
      </div>
      <div className="panel panel-quiet">
        <h2 className="panel-title">How each mode is measured</h2>
        <dl className="defs defs-compact">
          {MODES.map((m) => (
            <div key={m.id} className="defs-row">
              <dt>{m.label}</dt>
              <dd>{m.def}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

function FocusDrill() {
  const blocks = WEEK_DAYS.flatMap((spans, d) => summarise(spans).focus.map((s) => ({ ...s, day: d }))).sort(
    (a, b) => b.end - b.start - (a.end - a.start),
  );
  return (
    <div className="drill">
      <div className="tiles tiles-4">
        <Tile label="Focus blocks" def={DEFINITIONS.focus} value={String(DAYWEEK.focusBlocks)} delta={countDelta(DAYWEEK.focusBlocks, DAYWEEK.lastFocusBlocks, 'block', 'blocks')} />
        <Tile label="Switches per hour" def={DEFINITIONS.switches} value={String(DAYWEEK.switchesPerHour)} delta={countDelta(DAYWEEK.switchesPerHour, DAYWEEK.lastSwitchesPerHour, 'switch', 'switches')} />
        <Tile label="Time in focus blocks" def="Total length of all focus blocks that week." value={minutes(DAYWEEK.focusMinutes)} />
        <Tile label="Longest" def="Your longest focus block that week." value={minutes(DAYWEEK.longestFocus)} note={DAYWEEK.longestFocusNote} />
      </div>
      <div className="panel panel-flush">
        <ol className="spans spans-days">
          {blocks.slice(0, 12).map((b, i) => (
            <li key={i} className="spans-day-row">
              <span className="spans-day">{DAYS[b.day]}</span>
              <ol className="spans spans-inner">
                <SpanRow span={b} hideFocusTag />
              </ol>
            </li>
          ))}
        </ol>
      </div>
      <p className="panel-foot">Showing the 12 longest of {DAYWEEK.focusBlocks}. Only creating, deep reading and learning count as focus blocks.</p>
    </div>
  );
}

function TopicsDrill() {
  return (
    <div className="drill-grid drill-grid-8-4">
      <div className="panel">
        <h2 className="panel-title">Share of classified time</h2>
        <BarList
          label="Topics that week, with the week before marked"
          delta={ptsDelta}
          rows={[...TOPICS].sort((a, b) => (a.name === 'Other' ? 1 : b.name === 'Other' ? -1 : b.share - a.share)).map((t) => ({
            key: t.name,
            label: (
              <span className="barlist-label-swatch">
                <span className="swatch" style={{ background: `var(${t.token})` }} />
                {t.name}
              </span>
            ),
            value: t.share,
            previous: LAST_WEEK_TOPICS[t.name],
          }))}
        />
        <p className="panel-foot legend-inline">
          <span className="prev-key" aria-hidden="true" /> The week before
        </p>
      </div>
      <div className="panel panel-quiet">
        <h2 className="panel-title">How topics are found</h2>
        <p className="prose">Text on the page is read in memory on your device, matched to one of 24 topics, and dropped. Only the topic is kept.</p>
        <p className="prose">
          <strong className="em">{percent(UNCLASSIFIED_SHARE)} unclassified.</strong> Pages with too little text, or not in English, aren’t classified yet.
        </p>
        <p className="prose">
          <strong className="em">Other</strong> groups {OTHER_TOPICS.length} topics: {OTHER_TOPICS.join(', ').toLowerCase()}.
        </p>
      </div>
    </div>
  );
}

/* ---------- This week, so far ---------- */

/** The default: Week 51 from Monday to now, against the same days last week. The full readout waits for Sunday. */
function WeekSoFar({ asOf, notice }: { asOf?: string; notice?: ReactNode } = {}) {
  const { thisWeek: w, dayweek } = useScopeData();
  const days = [...w.days, ...Array.from({ length: 7 - w.days.length }, () => [])];
  const vs = 'vs Mon to Sat last week';
  return (
    <div className="page">
      {notice}
      <PageHeader eyebrow={`This week · Week ${w.number} · Monday to today`} title={w.label} badge={asOf} actions={<WeekActions prev="/week/50" />} />
      <section className="hero" aria-labelledby="sofar-sentence">
        <div className="hero-figure">
          <p className="metric-label">
            <span>Active share so far</span>
            <Definition term="Active share">{DEFINITIONS.active}</Definition>
            <ScopeTag />
          </p>
          <Figure value={percent(w.active)} size="display" />
          <DeltaTag delta={shareDelta(w.active, w.lastActive)} context={vs} />
        </div>
        <div className="hero-side">
          <p id="sofar-sentence" className="hero-sentence">
            {w.sentence}
          </p>
        </div>
      </section>
      <section className="panel" aria-label="Time by mode so far">
        <ModeBar minutesByMode={w.modes} />
      </section>
      <section className="tiles tiles-4" aria-label="More numbers so far">
        {/* The same footer as every comparing tile: a delta under the figure, here against the same days last week. */}
        <Tile label="Focus blocks" def={DEFINITIONS.focus} value={String(w.focusBlocks)} delta={countDelta(w.focusBlocks, w.lastFocusBlocks, 'block', 'blocks')} context={vs} />
        <Tile label="Switches per hour" def={DEFINITIONS.switches} value={String(w.switchesPerHour)} delta={countDelta(w.switchesPerHour, w.lastSwitchesPerHour, 'switch', 'switches')} context={vs} />
        <Tile label="Chosen for you" tag="Feeds" def={DEFINITIONS.chosen} value={percent(w.chosen)} delta={shareDelta(w.chosen, w.lastChosen)} context={vs} />
        <Tile label="After bedtime" def={DEFINITIONS.bedtime} value={minutes(w.afterBedtime)} valueLabel={minutesSpoken(w.afterBedtime)} delta={minutesDelta(w.afterBedtime, w.lastAfterBedtime)} context={vs} />
      </section>
      <section className="section" aria-labelledby="days-sofar">
        <SectionHead id="days-sofar" title="Day by day" sub="08:00 to 04:00. Sunday is still to come." />
        <div className="panel">
          <WeekStrips days={days} />
          <ModeLegend />
        </div>
      </section>
      <section className="panel goal-suggest week-last" aria-labelledby="last-week-title">
        <div>
          <p className="goal-suggest-eyebrow">Last week · Week {WEEK.number} · {WEEK.label}</p>
          <h2 id="last-week-title" className="goal-suggest-title">
            {percent(dayweek.active)} active, {dayweek.focusBlocks} focus blocks
          </h2>
          <p className="goal-suggest-why">{dayweek.sentence}</p>
        </div>
        <LinkButton href={href('/week/50')} icon="arrowRight">
          Last week’s readout
        </LinkButton>
      </section>
    </div>
  );
}

/* ---------- States ---------- */

/** Installed on Thursday: day 3 is today. Mon to Wed have nothing, and the week fills in day by day. */
function FirstWeek() {
  const days = FIRST_WEEK_DAYS;
  const s = summarise(days.flat());
  const daily = days.map(summarise);
  const best = busiestDay(daily);
  const dayNames = ['Thursday', 'Friday', 'Today'];
  return (
    <div className="page">
      <PageHeader eyebrow={`Your first week · day ${FIRST_WEEK.day} of 7`} title="14 – 20 Dec" actions={<WeekActions first />} />
      <section className="hero" aria-labelledby="first-sentence">
        <div className="hero-figure">
          <p className="metric-label">
            <span>Active share since Thursday</span>
            <Definition term="Active share">{DEFINITIONS.active}</Definition>
            <ScopeTag />
          </p>
          <Figure value={percent(s.active)} size="display" />
          <DeltaTag delta={null} />
        </div>
        <div className="hero-side">
          <p id="first-sentence" className="hero-sentence">
            {dayNames[best]} had the most focus so far: {daily[best]!.focusBlocks} blocks, {minutes(daily[best]!.focusMinutes)}. Comparisons start once a full week is in.
          </p>
        </div>
      </section>
      <section className="panel" aria-label="Time by mode">
        <ModeBar minutesByMode={s.mm} />
      </section>
      <section className="tiles tiles-4" aria-label="More numbers">
        <Tile label="Focus blocks" def={DEFINITIONS.focus} value={String(daily.reduce((a, d) => a + d.focusBlocks, 0))} delta={null} />
        <Tile label="Switches per hour" def={DEFINITIONS.switches} value={String(FIRST_WEEK.switchesPerHour)} delta={null} />
        <LockedTile label="Chosen for you" day={FEED_INSIGHT_DAY} />
        <Tile label="After bedtime" def={DEFINITIONS.bedtime} value={minutes(FIRST_WEEK.afterBedtime)} delta={null} />
      </section>
      <section className="section" aria-labelledby="days-first">
        <SectionHead id="days-first" title="Day by day" sub="Installed on Thursday 17 Dec. Monday to Wednesday have nothing to show." />
        <div className="panel">
          <WeekStrips days={[...Array.from({ length: FIRST_WEEK_OFFSET }, () => []), ...days, []]} notInstalled={FIRST_WEEK_OFFSET} />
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
          <li>
            <span className="timeline-dot" aria-hidden="true" />
            <span className="timeline-title">Goal suggestions</span>
            <span className="timeline-sub">After a full week of data</span>
          </li>
        </ol>
      </section>
    </div>
  );
}

function EmptyWeek() {
  return (
    <div className="page">
      <PageHeader eyebrow="Week 51" title="14 – 20 Dec" actions={<WeekActions first />} />
      <section className="empty-week" aria-labelledby="empty-title">
        <div className="empty-week-ghost" aria-hidden="true">
          <WeekStrips days={[[], [], [], [], [], [], []]} interactive={false} />
        </div>
        <div className="empty-week-card">
          <p className="goal-suggest-eyebrow">Recording · on this device</p>
          <h2 id="empty-title" className="empty-title">
            Your first readout is 7 minutes away
          </h2>
          <div className="empty-progress" role="progressbar" aria-valuemin={0} aria-valuemax={10} aria-valuenow={3} aria-label="Minutes on screen so far">
            <span style={{ width: '30%' }} />
          </div>
          <p className="empty-body">
            <strong className="num">3 of 10 min</strong> on screen so far. Browse as usual; Today fills in first, then this week.
          </p>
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

/** Mirrors the Week layout block for block, so nothing jumps when data arrives. */
function LoadingWeek() {
  return (
    <div className="page" aria-busy="true" aria-label="Loading this week">
      <header className="page-head">
        <div className="page-head-text">
          <Skeleton width={220} height={16} />
          <Skeleton width={180} height={36} />
        </div>
        <div className="page-actions">
          <Skeleton width={72} height={32} radius={8} />
          <Skeleton width={84} height={36} radius={8} />
        </div>
      </header>
      <section className="hero hero-week">
        <div className="hero-figure">
          <Skeleton width={96} height={16} />
          <Skeleton width={150} height={64} />
          <Skeleton width={150} height={16} />
        </div>
        <div className="hero-side">
          <Skeleton width="80%" height={26} />
          <Skeleton width="55%" height={26} />
          <Skeleton width="100%" height={56} />
        </div>
        <div className="hero-strip">
          <Skeleton width={200} height={18} />
          <Skeleton width="100%" height={24} radius={6} />
          <Skeleton width="100%" height={36} />
        </div>
      </section>
      <section className="tiles tiles-4">
        {[0, 1, 2, 3].map((i) => (
          <div className="tile" key={i}>
            <Skeleton width={110} height={16} />
            <Skeleton width={64} height={32} />
            <Skeleton width={120} height={14} />
            <Skeleton width="100%" height={44} />
          </div>
        ))}
      </section>
      <section className="panel">
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <Skeleton key={i} width="100%" height={22} radius={4} />
        ))}
      </section>
    </div>
  );
}

/** The last week that could be read stays on screen, dimmed, under the banner. */
function ErrorWeek() {
  // One page, one column: the banner sits above this week's cached copy, the week it names, at the normal width.
  return (
    <WeekSoFar
      asOf="As of 08:12"
      notice={
        <Notice
          tone="attention"
          title="This week couldn’t be read"
          action={
            <Button icon="refresh" onClick={() => navigate('/week')}>
              Try again
            </Button>
          }
        >
          The browser’s local database didn’t answer. Nothing was lost, and recording continues. Below is this week as it stood at 08:12 this morning.
        </Notice>
      }
    />
  );
}
