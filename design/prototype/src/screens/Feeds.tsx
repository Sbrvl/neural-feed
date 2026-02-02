import { useEffect, useState } from 'react';
import {
  WEEK, DAILY, PLATFORMS, CREATORS, OTHER_CREATOR_COUNT, FORMATS, HOURS, BEDTIME_INDEX, DAY_HOURS, DAYS, SESSIONS,
  hourLabel, intentionLabel, platformById, type Platform, type PermissionState, type PlatformId, FEED_NOTE, FORMATS_NOTE
} from '../data';
import { minutes, minutesSpoken, percent, minutesDelta, shareDelta } from '../format';
import { href, navigate } from '../router';
import { Icon } from '../icons';
import { SiteIcon } from '../logos';
import { Button, Figure, DeltaTag, Definition, PlatformName, Segmented, Notice, Switch, PermissionBadge, useToast } from '../ui';
import { ShareBar, BarList, HourStrip } from '../charts';
import { PageHeader, WeekActions, SectionHead, Tile, DEFINITIONS } from './shared';

export type FeedDrill = 'creators' | 'formats' | 'hours' | 'sessions';
const DRILLS: { id: FeedDrill; label: string; sub: string }[] = [
  { id: 'creators', label: 'Creators', sub: 'Who took your time' },
  { id: 'formats', label: 'Formats', sub: 'Short video to documents' },
  { id: 'hours', label: 'Hours', sub: 'Day by hour' },
  { id: 'sessions', label: 'Sessions', sub: `${WEEK.sessions} that week` },
];
export const isFeedDrill = (s: string): s is FeedDrill => DRILLS.some((d) => d.id === s);

export function FeedsView() {
  return (
    <div className="page">
      <PageHeader eyebrow={`Last week · Week ${WEEK.number} · 6 feeds`} title="Feeds" sub="What the feeds put in front of you, and who chose it." actions={<WeekActions />} />

      <section className="hero hero-feeds" aria-label="Feed numbers">
        <div className="hero-figure">
          <p className="metric-label">
            <span>Chosen for you</span>
            <Definition term="Chosen for you">{DEFINITIONS.chosen}</Definition>
          </p>
          <Figure value={percent(WEEK.chosen)} size="display" />
          <DeltaTag delta={shareDelta(WEEK.chosen, WEEK.lastWeekChosen)} />
        </div>
        <div className="hero-side">
          <p className="hero-sentence">{WEEK.sentence}</p>
          <ShareBar chosen={WEEK.chosen} sponsored={WEEK.sponsored} unknown={WEEK.unknownSourceShare} />
        </div>
      </section>

      <section className="tiles tiles-3" aria-label="More feed numbers">
        <Tile
          label="Feed time"
          def={DEFINITIONS.feedTime}
          value={minutes(WEEK.feedMinutes)}
          valueLabel={minutesSpoken(WEEK.feedMinutes)}
          delta={minutesDelta(WEEK.feedMinutes, WEEK.lastWeekFeedMinutes)}
          days={DAILY.feedMinutes}
          format={minutes}
        />
        <Tile
          label="Quick skips"
          def={DEFINITIONS.quickSkips}
          value={percent(WEEK.quickSkips)}
          delta={shareDelta(WEEK.quickSkips, WEEK.lastWeekQuickSkips)}
          days={DAILY.quickSkips}
          format={percent}
        />
        <Tile
          label="Longest session"
          def={DEFINITIONS.longest}
          value={minutes(WEEK.longestSession)}
          delta={minutesDelta(WEEK.longestSession, WEEK.lastWeekLongestSession)}
          days={DAILY.longestSession}
          format={minutes}
          highlight={WEEK.longestSessionDay}
          note={WEEK.longestSessionNote}
        />
      </section>

      <section className="section" aria-labelledby="insights-title">
        <SectionHead id="insights-title" title="By platform" sub="One thing worth knowing about each feed that week." />
        <div className="insights">
          {PLATFORMS.map((p) => (
            <InsightCard key={p.id} p={p} />
          ))}
        </div>
      </section>

      <section className="section" aria-labelledby="closer-title">
        <SectionHead id="closer-title" title="Look closer" />
        <nav className="closer" aria-label="Feed drill-downs">
          {DRILLS.map((x) => (
            <a key={x.id} className="closer-link" href={href('/feeds/' + x.id)}>
              <span className="closer-title">{x.label}</span>
              <span className="closer-sub">{x.sub}</span>
              <Icon name="arrowRight" />
            </a>
          ))}
        </nav>
      </section>

      <section className="section" aria-labelledby="manage-title">
        <SectionHead id="manage-title" title="Platforms" sub={`Each feed is read only after you turn it on and Chrome grants access. ${FEED_NOTE}`} />
        <PlatformToggles />
      </section>
    </div>
  );
}

function InsightCard({ p }: { p: Platform }) {
  const needs = p.permission === 'needs-permission';
  return (
    <article className="insight">
      <header className="insight-head">
        <span className="insight-brand">
          <SiteIcon domain={p.host} size={24} tone="brand" />
          {p.name}
        </span>
        <span className="insight-min num">{minutes(p.minutes)}</span>
      </header>
      <p className="insight-headline">{p.insight.headline}</p>
      <p className="insight-detail">{p.insight.detail}</p>
      <ShareBar chosen={p.chosen} sponsored={p.sponsored} size="sm" showLegend={false} />
      <footer className="insight-foot">
        {needs ? (
          <span className="insight-warn">
            <Icon name="warning" size={14} /> Paused since 11 Dec
          </span>
        ) : (
          <span className="insight-meta num">
            {p.posts} posts · {p.sessions} {p.sessions === 1 ? 'session' : 'sessions'}
          </span>
        )}
        <a className="more-link" href={href('/feeds/' + p.id)} aria-label={p.name + ' details'}>
          Details <Icon name="arrowRight" size={14} />
        </a>
      </footer>
    </article>
  );
}

/** Feed switches. `fresh` is a new install: every feed starts off, nothing has been granted, and nothing refers to history. */
export function PlatformToggles({ compact = false, fresh = false, onCount }: { compact?: boolean; fresh?: boolean; onCount?: (on: number) => void }) {
  const toast = useToast();
  const [state, setState] = useState<Record<PlatformId, PermissionState | 'requesting'>>(
    () => Object.fromEntries(PLATFORMS.map((p) => [p.id, fresh ? 'off' : p.permission])) as Record<PlatformId, PermissionState>,
  );
  const turnOn = (id: PlatformId, name: string) => {
    setState((s) => ({ ...s, [id]: 'requesting' }));
    window.setTimeout(() => {
      setState((s) => ({ ...s, [id]: 'on' }));
      toast({ text: `${name} is on. Reading starts on the next page load.` });
    }, 900);
  };
  const on = Object.values(state).filter((s) => s === 'on').length;
  useEffect(() => onCount?.(on), [on, onCount]);
  return (
    <ul className={`toggles${compact ? ' toggles-compact' : ''}`}>
      {PLATFORMS.map((p) => {
        const st = state[p.id];
        return (
          <li key={p.id} className="toggle-row">
            <SiteIcon domain={p.host} size={32} tone="brand" />
            <div className="toggle-main">
              <span className="toggle-name">{p.name}</span>
              <p className="toggle-note">
                {st === 'needs-permission'
                  ? 'Chrome access was removed on 11 Dec, so nothing is read. Turn it on to allow access again.'
                  : st === 'requesting'
                    ? 'Waiting for Chrome. Choose Allow in the dialog.'
                    : st === 'off'
                      ? `Off. Turn on to allow ${p.host}.`
                      : p.termsNote === FEED_NOTE
                        ? null
                        : p.termsNote}
              </p>
              {st === 'needs-permission' && <PermissionBadge state={st} />}
            </div>
            <div className="toggle-control">
              {st === 'requesting' ? (
                <span className="badge badge-pending">
                  <span className="spinner" aria-hidden="true" /> Asking Chrome
                </span>
              ) : null}
              <Switch
                hideLabel
                label={`Track ${p.name}`}
                checked={st === 'on' || st === 'requesting'}
                disabled={st === 'requesting'}
                onChange={(on) => (on ? turnOn(p.id, p.name) : setState((s) => ({ ...s, [p.id]: 'off' })))}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/* ---------- Platform detail ---------- */

export function PlatformDetail({ id }: { id: string }) {
  const p = platformById(id);
  if (!p) {
    return (
      <div className="page">
        <Notice tone="attention" title="No such platform">
          <a href={href('/feeds')}>Back to feeds</a>
        </Notice>
      </div>
    );
  }
  const half = p.topCreators.reduce((a, [, m]) => a + m, 0);
  return (
    <div className="page">
      <nav className="crumbs" aria-label="Breadcrumb">
        <a href={href('/feeds')}>Feeds</a>
        <Icon name="chevronRight" size={14} />
        <span aria-current="page">{p.name}</span>
      </nav>
      <PageHeader
        eyebrow={<PlatformName id={p.id} name={`${p.host} · week ${WEEK.number}`} />}
        title={p.name}
        actions={p.permission !== 'on' ? <PermissionBadge state={p.permission} /> : undefined}
      />
      <section className="hero hero-feeds" aria-label={`${p.name} insight`}>
        <div className="hero-figure">
          <p className="metric-label">
            <span>Chosen for you</span>
            <Definition term="Chosen for you">{DEFINITIONS.chosen}</Definition>
          </p>
          <Figure value={percent(p.chosen)} size="display" />
          <p className="hero-caption">of {minutes(p.minutes)} on {p.name}</p>
        </div>
        <div className="hero-side">
          <p className="hero-sentence">{p.detailSentence}</p>
          <ShareBar chosen={p.chosen} sponsored={p.sponsored} />
        </div>
      </section>
      <section className="tiles tiles-4" aria-label={`${p.name} numbers`}>
        <Tile label="Feed time" def={DEFINITIONS.feedTime} value={minutes(p.minutes)} delta={minutesDelta(p.minutes, p.lastWeekMinutes)} />
        <Tile label="Quick skips" def={DEFINITIONS.quickSkips} value={percent(p.quickSkips)} />
        <Tile label="Posts on screen" def="Posts that were the focal item for at least 1 second." value={String(p.posts)} />
        <Tile label="Sessions" def="Continuous time in this feed, with gaps under 5 minutes." value={String(p.sessions)} />
      </section>
      <div className="drill-grid">
        <div className="panel">
          <h2 className="panel-title">Formats</h2>
          <BarList label={`${p.name} formats`} rows={p.formats.map(([f, v]) => ({ key: f, label: f, value: v }))} />
        </div>
        <div className="panel">
          <h2 className="panel-title">Creators</h2>
          <p className="prose">
            {p.topCreators.length} creators made {percent(half / p.minutes)} of your {p.name} time.
          </p>
          <BarList
            label={`Top ${p.name} creators`}
            format={(v) => v + ' min'}
            rows={p.topCreators.map(([h, m]) => ({ key: h, label: <span className="mono-handle">{h}</span>, value: m }))}
          />
        </div>
      </div>
      <Notice title={p.id === 'linkedin' ? 'Read-only on LinkedIn' : 'What is read here'}>{p.termsNote.replace(/^Read-only\. /, '')}</Notice>
    </div>
  );
}

/* ---------- Feed drill-downs ---------- */

export function FeedDrillView({ id }: { id: FeedDrill }) {
  const current = DRILLS.find((x) => x.id === id) ?? DRILLS[0]!;
  return (
    <div className="page">
      <nav className="crumbs" aria-label="Breadcrumb">
        <a href={href('/feeds')}>Feeds</a>
        <Icon name="chevronRight" size={14} />
        <span aria-current="page">{current.label}</span>
      </nav>
      <PageHeader title={current.label} sub={`${WEEK.longLabel}, 6 feeds.`} />
      <div className="drill-tabs">
        <Segmented label="Feed drill-down" value={id} onChange={(v) => navigate('/feeds/' + v)} options={DRILLS.map((x) => ({ value: x.id, label: x.label }))} />
      </div>
      {id === 'creators' && <CreatorsDrill />}
      {id === 'formats' && <FormatsDrill />}
      {id === 'hours' && <HoursDrill />}
      {id === 'sessions' && <SessionsDrill />}
    </div>
  );
}

function CreatorsDrill() {
  const top = CREATORS.reduce((a, c) => a + c.minutes, 0);
  return (
    <div className="drill">
      <section className="hero hero-feeds" aria-label="Creators">
        <div className="hero-figure">
          <p className="metric-label">
            <span>Share of feed time</span>
          </p>
          <Figure value={percent(top / WEEK.feedMinutes)} size="display" />
        </div>
        <div className="hero-side">
          <p className="hero-sentence">
            of your feed time went to 5 creators. The rest was spread across {OTHER_CREATOR_COUNT.toLocaleString('en-GB')} others.
          </p>
        </div>
      </section>
      <div className="panel">
          <h2 className="panel-title">Top 5 by time</h2>
          <BarList
            label="Top creators by minutes"
            format={(v) => v + ' min'}
            rows={CREATORS.map((c) => ({
              key: c.handle,
              label: (
                <span className="barlist-label-stack">
                  <span className="mono-handle">{c.handle}</span>
                  <span className="barlist-label-sub">{platformById(c.platform)?.name}</span>
                </span>
              ),
              value: c.minutes,
            }))}
          />
      </div>
      <Notice title="Handles are kept for 30 days">They’re stored only to work out this list, and are deleted with the rest of the raw events. Weekly totals stay.</Notice>
    </div>
  );
}

function FormatsDrill() {
  // The two biggest moves in share, then everything else.
  const moves = [...FORMATS].sort((a, b) => Math.abs(b[1] - b[2]) - Math.abs(a[1] - a[2]));
  const rest = Math.max(0, ...moves.slice(2).map(([, v, prev]) => Math.round(Math.abs(v - prev) * 100)));
  return (
    <div className="drill drill-grid">
      <div className="panel">
        <h2 className="panel-title">Feed time by format</h2>
        <BarList label="Formats that week, with the week before marked" rows={FORMATS.map(([f, v, prev]) => ({ key: f, label: f, value: v, previous: prev }))} />
        <p className="panel-foot legend-inline">
          <span className="prev-key" aria-hidden="true" /> The week before
        </p>
      </div>
      <div className="panel">
        <h2 className="panel-title">What moved</h2>
        <ul className="moves">
          {moves.slice(0, 2).map(([f, v, prev]) => (
            <li key={f}>
              <span>{f}</span>
              <DeltaTag delta={shareDelta(v, prev)} />
            </li>
          ))}
          <li>
            <span>Everything else</span>
            <span className="delta">within {rest} {rest === 1 ? 'pt' : 'pts'}</span>
          </li>
        </ul>
        <p className="prose">{FORMATS_NOTE}</p>
      </div>
    </div>
  );
}

function HoursDrill() {
  const max = Math.max(...DAY_HOURS.flat());
  return (
    <div className="drill">
      <div className="panel">
        <h2 className="panel-title">Feed time by hour, all week</h2>
        <HourStrip minutes={HOURS} bedtimeIndex={BEDTIME_INDEX} />
      </div>
      <div className="panel">
        <h2 className="panel-title">Day by hour</h2>
        <div className="heat" role="table" aria-label="Feed minutes by day and hour">
          <div role="row" className="heat-row heat-axis">
            <span role="columnheader" className="heat-day">
              <span className="visually-hidden">Day</span>
            </span>
            {HOURS.map((_, h) => (
              <span role="columnheader" key={h} className="heat-hour">
                {h % 4 === 0 ? hourLabel(h).slice(0, 2) : <span className="visually-hidden">{hourLabel(h)}</span>}
              </span>
            ))}
          </div>
          {DAY_HOURS.map((row, d) => (
            <div role="row" key={d} className="heat-row">
              <span role="rowheader" className="heat-day">
                {DAYS[d]}
              </span>
              {row.map((m, h) => (
                <span
                  role="cell"
                  key={h}
                  className={`heat-cell${m === 0 ? ' is-zero' : ''}${h >= BEDTIME_INDEX ? ' is-late' : ''}`}
                  style={{ '--v': m / max } as React.CSSProperties}
                  title={`${DAYS[d]} ${hourLabel(h)}: ${m} min`}
                >
                  <span className="visually-hidden">{m} min</span>
                </span>
              ))}
            </div>
          ))}
        </div>
        <div className="heat-key" aria-hidden="true">
          <span className="heat-zero-swatch" />
          <span>None</span>
          <span className="heat-ramp" />
          <span>1</span>
          <span aria-hidden="true">to</span>
          <span>{max} min in an hour</span>
          <span className="heat-late-key">
            <span className="heat-late-swatch" /> After bedtime
          </span>
        </div>
      </div>
      <p className="panel-foot">Days roll over at 04:00, so a session that runs past midnight counts towards the day it started.</p>
    </div>
  );
}

function SessionsDrill() {
  const toast = useToast();
  return (
    <div className="drill">
      <div className="panel panel-flush">
        <table className="sessions">
          <caption className="visually-hidden">Longest feed sessions that week</caption>
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col">Feed</th>
              <th scope="col" className="col-hide-sm">
                Time
              </th>
              <th scope="col" className="num">
                Length
              </th>
              <th scope="col" className="num col-hide-sm">
                Posts
              </th>
              <th scope="col" className="col-hide-sm">
                Chosen for you
              </th>
              <th scope="col" className="col-hide-sm">
                Intention
              </th>
            </tr>
          </thead>
          <tbody>
            {[...SESSIONS].sort((a, b) => b.minutes - a.minutes).slice(0, 15).map((s, i) => {
              const p = platformById(s.platform)!;
              return (
                <tr key={i}>
                  <td>
                    {s.day} <span className="muted">{s.date.replace(' Dec', '')}</span>
                    <span className="sessions-time-inline clock">
                      {s.start}–{s.end}
                    </span>
                  </td>
                  <td>
                    <PlatformName id={p.id} name={p.name} />
                    <span className="sessions-meta-inline">
                      {percent(s.chosen)} chosen for you · {s.intention ? intentionLabel(s.intention) : 'Not asked'}
                    </span>
                  </td>
                  <td className="num clock col-hide-sm">
                    {s.start}–{s.end}
                  </td>
                  <td className="num">{minutes(s.minutes)}</td>
                  <td className="num col-hide-sm">{s.posts}</td>
                  <td className="col-hide-sm">
                    <span className="sessions-share">
                      <ShareBar chosen={s.chosen} size="sm" showLegend={false} />
                      <span className="num">{percent(s.chosen)}</span>
                    </span>
                  </td>
                  <td className="col-hide-sm">{s.intention ? <span className="chip">{intentionLabel(s.intention)}</span> : <span className="muted">Not asked</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="panel-foot">The 15 longest of {WEEK.sessions} sessions. A session ends after 5 minutes away from the feed.</p>
      <Button variant="quiet" icon="download" onClick={() => toast({ text: 'Saved neuralfeed-sessions-week-50.csv' })}>
        Export sessions as CSV
      </Button>
    </div>
  );
}

