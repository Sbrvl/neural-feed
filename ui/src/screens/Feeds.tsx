import { FORMATS, PLATFORMS } from '@neuralfeed/core/constants';
import type { DailyRollup, Format, Platform } from '@neuralfeed/core/domain';
import { FORMAT_LABELS, PLATFORM_LABELS } from '@neuralfeed/core/labels';
import { addDays } from '@neuralfeed/core/time';
import { BarList, ShareBar } from '../charts/bars';
import { clockAt } from '../charts/daytime';
import { fromRollover, Heatmap, HourStrip } from '../charts/time';
import { WEEKDAYS } from '../charts/useWidth';
import { useData, type Creators, type DataState } from '../data';
import { duration, durationDelta, durationSpoken, share, shareDelta } from '../format';
import { Icon } from '../icons';
import { SiteMark, PlatformName } from '../marks/SiteMark';
import { Button } from '../primitives/Button';
import { Tile } from '../primitives/Card';
import { Definition } from '../primitives/Definition';
import { DeltaTag, Figure } from '../primitives/Figure';
import { Segmented } from '../primitives/Segmented';
import { Notice } from '../primitives/States';
import { DEFINITIONS } from '../dashboard/copy';
import { useHost } from '../dashboard/host';
import { INTENTION_LABELS } from '../dashboard/labels';
import {
  forDay,
  isoWeek,
  metrics,
  rangeLabel,
  shortDate,
  totals,
  weekDays,
} from '../dashboard/model';
import { Crumbs, PageHeader, SectionHead, WeekActions } from '../dashboard/parts';
import { href, navigate, useRoute } from '../dashboard/router';
import { PLATFORM_DOMAINS } from '../dashboard/spans';
import { Loaded } from '../dashboard/states';
import { loadFeeds, type FeedsData, type PlatformWeek } from './feeds-data';

export type FeedDrill = 'creators' | 'formats' | 'hours' | 'sessions';
const DRILLS: readonly { id: FeedDrill; label: string; sub: string }[] = [
  { id: 'creators', label: 'Creators', sub: 'Who took your time' },
  { id: 'formats', label: 'Formats', sub: 'Short video to documents' },
  { id: 'hours', label: 'Hours', sub: 'Day by hour' },
  { id: 'sessions', label: 'Sessions', sub: 'The longest runs' },
];
const isDrill = (s: string | undefined): s is FeedDrill => DRILLS.some((d) => d.id === s);
const isPlatform = (s: string | undefined): s is Platform =>
  (PLATFORMS as readonly (string | undefined)[]).includes(s);

const formatName = (f: Format) =>
  FORMAT_LABELS[f].charAt(0).toUpperCase() + FORMAT_LABELS[f].slice(1);

export default function FeedsScreen() {
  const route = useRoute();
  const param = route.query.get('w');
  const sub = route.path[1];
  const state = useData(`feeds:${param ?? ''}`, (source) => loadFeeds(source, param));
  return (
    <Loaded state={state} label="Loading feeds" tiles={3}>
      {(data) =>
        isDrill(sub) ? (
          <FeedDrillView id={sub} data={data} />
        ) : isPlatform(sub) ? (
          <PlatformDetail id={sub} data={data} />
        ) : (
          <FeedsView data={data} />
        )
      }
    </Loaded>
  );
}

function weekEyebrow(data: FeedsData): string {
  const current = data.live.day <= data.end;
  return `${current ? 'This week' : 'Week'} · Week ${String(isoWeek(data.start))} · ${rangeLabel(data.start, data.end)}`;
}

function stepper(data: FeedsData) {
  const current = data.live.day <= data.end;
  return {
    prev: `${route()}?w=${addDays(data.start, -7)}`,
    next: current ? undefined : `${route()}?w=${addDays(data.start, 7)}`,
  };
}
const route = () => `/${window.location.hash.replace(/^#\/?/, '').split('?')[0] ?? 'feeds'}`;

/** "38 min more in feeds than last week. TikTok grew most, by 24 min." */
function feedSentence(data: FeedsData): string {
  const now = totals(data.feeds).attendedMs;
  const before = totals(data.before).attendedMs;
  if (now === 0) return 'No feed time this week yet.';
  if (before === 0) return `${duration(now)} in feeds this week.`;
  const change = now - before;
  const grew = data.platforms
    .map((p) => ({ p: p.now.platform, d: p.now.ms - p.before.ms }))
    .reduce((a, b) => (b.d > a.d ? b : a));
  const lead =
    Math.abs(change) < 60_000
      ? 'About the same time in feeds as last week.'
      : `${duration(Math.abs(change))} ${change < 0 ? 'less' : 'more'} in feeds than last week.`;
  return grew.d >= 60_000
    ? `${lead} ${PLATFORM_LABELS[grew.p]} grew most, by ${duration(grew.d)}.`
    : lead;
}

const daily = (data: FeedsData, pick: (r: DailyRollup[]) => number) =>
  weekDays(data.start).map((day) => pick(forDay(data.feeds, day)));

function FeedsView({ data }: { data: FeedsData }) {
  const host = useHost();
  const now = metrics(data.feeds);
  const before = metrics(data.before);
  const t = totals(data.feeds);
  const all = sourceSharesOf(t);
  const dailyFeed = daily(data, (r) => totals(r).attendedMs);
  const dailyLongest = daily(data, (r) => Math.max(0, ...totals(r).sessionMs));
  const longestDay = dailyLongest.indexOf(Math.max(0, ...dailyLongest));
  const active = data.platforms.filter(
    (p) => p.now.ms > 0 || data.settings.platforms[p.now.platform] !== 'off',
  );
  return (
    <div className="page">
      <PageHeader
        eyebrow={weekEyebrow(data)}
        title="Feeds"
        sub="What the feeds put in front of you, and who chose it."
        actions={<WeekActions {...stepper(data)} />}
      />
      <section className="hero hero-feeds" aria-label="Feed numbers">
        <div className="hero-figure">
          <p className="metric-label">
            <span>Chosen for you</span>
            <Definition term="Chosen for you">{DEFINITIONS.chosen}</Definition>
          </p>
          <Figure
            value={now.chosen_for_you === null ? '–' : share(now.chosen_for_you)}
            size="display"
          />
          <DeltaTag
            delta={
              now.chosen_for_you !== null && before.chosen_for_you !== null
                ? shareDelta(now.chosen_for_you, before.chosen_for_you)
                : null
            }
          />
        </div>
        <div className="hero-side">
          <p className="hero-sentence">{feedSentence(data)}</p>
          {t.attendedMs > 0 && (
            <ShareBar chosen={all.chosen} sponsored={all.sponsored} unknown={all.unknown} />
          )}
        </div>
      </section>

      <section className="tiles tiles-3" aria-label="More feed numbers">
        <Tile
          label="Feed time"
          definition={DEFINITIONS.feedTime}
          value={duration(t.attendedMs)}
          valueLabel={durationSpoken(t.attendedMs)}
          delta={durationDelta(t.attendedMs, totals(data.before).attendedMs)}
          days={dailyFeed}
          format={duration}
        />
        <Tile
          label="Quick skips"
          definition={DEFINITIONS.quickSkips}
          value={now.quick_skips === null ? '–' : share(now.quick_skips)}
          delta={
            now.quick_skips !== null && before.quick_skips !== null
              ? shareDelta(now.quick_skips, before.quick_skips)
              : null
          }
          days={daily(data, (r) => metrics(r).quick_skips ?? 0)}
          format={share}
        />
        <Tile
          label="Longest session"
          definition={DEFINITIONS.longest}
          value={duration(now.longest_feed_session ?? 0)}
          delta={durationDelta(now.longest_feed_session ?? 0, before.longest_feed_session ?? 0)}
          days={dailyLongest}
          format={duration}
          highlight={longestDay}
          note={dailyLongest[longestDay] ? WEEKDAYS[longestDay] : undefined}
        />
      </section>

      <section className="section" aria-labelledby="insights-title">
        <SectionHead
          id="insights-title"
          title="By platform"
          sub="How each feed you turned on was spent this week."
        />
        <div className="insights">
          {active.map((p) => (
            <InsightCard
              key={p.now.platform}
              p={p.now}
              access={data.settings.platforms[p.now.platform]}
            />
          ))}
        </div>
      </section>

      <section className="section" aria-labelledby="closer-title">
        <SectionHead id="closer-title" title="Look closer" />
        <nav className="closer" aria-label="Feed drill-downs">
          {DRILLS.map((x) => (
            <a key={x.id} className="closer-link" href={href(`/feeds/${x.id}`)}>
              <span className="closer-title">{x.label}</span>
              <span className="closer-sub">{x.sub}</span>
              <Icon name="arrowRight" />
            </a>
          ))}
        </nav>
      </section>

      {host.platformControls && (
        <section className="section" aria-labelledby="manage-title">
          <SectionHead
            id="manage-title"
            title="Platforms"
            sub="Each feed is read only after you turn it on and Chrome grants access. It reads the page you have open, in memory."
          />
          {host.platformControls}
        </section>
      )}
    </div>
  );
}

const sourceSharesOf = (t: ReturnType<typeof totals>) => {
  const sum = Object.values(t.msBySource).reduce((a, b) => a + b, 0) || 1;
  return {
    chosen: (t.msBySource.suggested + t.msBySource.sponsored) / sum,
    sponsored: t.msBySource.sponsored / sum,
    unknown: t.msBySource.unknown / sum,
  };
};

/** The format with the most time, as one line. */
function headline(p: PlatformWeek): string {
  if (p.ms === 0) return 'Nothing this week.';
  return `${share(p.sources.chosen)} chosen for you.`;
}

function detail(p: PlatformWeek): string | null {
  const top = FORMATS.filter((f) => (p.formats[f] ?? 0) > 0).sort(
    (a, b) => (p.formats[b] ?? 0) - (p.formats[a] ?? 0),
  )[0];
  if (!top || p.ms === 0) return null;
  return `Mostly ${FORMAT_LABELS[top]}, ${share((p.formats[top] ?? 0) / p.ms)} of the time. Longest session ${duration(p.longestMs)}.`;
}

function InsightCard({
  p,
  access,
}: {
  p: PlatformWeek;
  access: 'on' | 'off' | 'needs-permission';
}) {
  const name = PLATFORM_LABELS[p.platform];
  return (
    <article className="insight">
      <header className="insight-head">
        <span className="insight-brand">
          <SiteMark domain={PLATFORM_DOMAINS[p.platform]} size={24} tone="brand" />
          {name}
        </span>
        <span className="insight-min num">{duration(p.ms)}</span>
      </header>
      <p className="insight-headline">{headline(p)}</p>
      {detail(p) && <p className="insight-detail">{detail(p)}</p>}
      <ShareBar
        chosen={p.sources.chosen}
        sponsored={p.sources.sponsored}
        size="sm"
        showLegend={false}
      />
      <footer className="insight-foot">
        {access === 'needs-permission' ? (
          <span className="insight-warn">
            <Icon name="warning" size={14} /> Paused: Chrome access was removed
          </span>
        ) : (
          <span className="insight-meta num">
            {p.posts} posts · {p.sessions} {p.sessions === 1 ? 'session' : 'sessions'}
          </span>
        )}
        <a className="more-link" href={href(`/feeds/${p.platform}`)} aria-label={`${name} details`}>
          Details <Icon name="arrowRight" size={14} />
        </a>
      </footer>
    </article>
  );
}

/* ---------- Platform detail ---------- */

function PlatformDetail({ id, data }: { id: Platform; data: FeedsData }) {
  const entry = data.platforms.find((p) => p.now.platform === id);
  const creators = useData(`creators:${id}:${data.start}`, (source) =>
    source.getCreators(data.range, 5, id),
  );
  if (!entry) return null;
  const p = entry.now;
  const name = PLATFORM_LABELS[id];
  const formats = FORMATS.filter((f) => (p.formats[f] ?? 0) > 0);
  return (
    <div className="page">
      <Crumbs parent="Feeds" to="/feeds" current={name} />
      <PageHeader eyebrow={<PlatformName id={id} />} title={name} />
      <section className="hero hero-feeds" aria-label={`${name} insight`}>
        <div className="hero-figure">
          <p className="metric-label">
            <span>Chosen for you</span>
            <Definition term="Chosen for you">{DEFINITIONS.chosen}</Definition>
          </p>
          <Figure value={share(p.sources.chosen)} size="display" />
          <p className="hero-caption">
            of {duration(p.ms)} on {name}
          </p>
        </div>
        <div className="hero-side">
          <p className="hero-sentence">{detail(p) ?? headline(p)}</p>
          <ShareBar
            chosen={p.sources.chosen}
            sponsored={p.sources.sponsored}
            unknown={p.sources.unknown}
          />
        </div>
      </section>
      <section className="tiles tiles-4" aria-label={`${name} numbers`}>
        <Tile
          label="Feed time"
          definition={DEFINITIONS.feedTime}
          value={duration(p.ms)}
          delta={durationDelta(p.ms, entry.before.ms)}
        />
        <Tile
          label="Quick skips"
          definition={DEFINITIONS.quickSkips}
          value={p.quickSkips === null ? '–' : share(p.quickSkips)}
        />
        <Tile
          label="Posts on screen"
          definition="Posts that were the focal item for at least 1 second."
          value={String(p.posts)}
        />
        <Tile
          label="Sessions"
          definition="Continuous time in this feed, with gaps under 5 minutes."
          value={String(p.sessions)}
        />
      </section>
      <div className="drill-grid">
        <div className="panel">
          <h2 className="panel-title">Formats</h2>
          {formats.length > 0 ? (
            <BarList
              label={`${name} formats`}
              rows={formats.map((f) => ({
                key: f,
                label: formatName(f),
                value: (p.formats[f] ?? 0) / (p.ms || 1),
              }))}
            />
          ) : (
            <p className="prose">Nothing this week.</p>
          )}
        </div>
        <div className="panel">
          <h2 className="panel-title">Creators</h2>
          <CreatorList state={creators} name={name} />
        </div>
      </div>
    </div>
  );
}

function CreatorList({ state, name }: { state: DataState<Creators>; name: string }) {
  if (state.status !== 'ready')
    return (
      <p className="prose">
        {state.status === 'loading' ? 'Loading…' : 'Creators couldn’t be read.'}
      </p>
    );
  const { top, totalMs } = state.data;
  if (top.length === 0) return <p className="prose">No creators recorded this week.</p>;
  const topMs = top.reduce((a, c) => a + c.ms, 0);
  return (
    <>
      <p className="prose">
        {top.length} creators made {share(topMs / (totalMs || 1))} of your {name} time.
      </p>
      <BarList
        label={`Top ${name} creators`}
        format={duration}
        rows={top.map((c) => ({
          key: c.handle,
          label: <span className="mono-handle">{c.handle}</span>,
          value: c.ms,
        }))}
      />
    </>
  );
}

/* ---------- Drill-downs ---------- */

function FeedDrillView({ id, data }: { id: FeedDrill; data: FeedsData }) {
  const current = DRILLS.find((x) => x.id === id);
  return (
    <div className="page">
      <Crumbs parent="Feeds" to="/feeds" current={current?.label ?? ''} />
      <PageHeader
        title={current?.label ?? ''}
        sub={`${rangeLabel(data.start, data.end)}, every feed you turned on.`}
      />
      <div className="drill-tabs">
        <Segmented
          label="Feed drill-down"
          value={id}
          onChange={(v) => {
            navigate(`/feeds/${v}`);
          }}
          options={DRILLS.map((x) => ({ value: x.id, label: x.label }))}
        />
      </div>
      {id === 'creators' && <CreatorsDrill data={data} />}
      {id === 'formats' && <FormatsDrill data={data} />}
      {id === 'hours' && <HoursDrill data={data} />}
      {id === 'sessions' && <SessionsDrill data={data} />}
    </div>
  );
}

function CreatorsDrill({ data }: { data: FeedsData }) {
  const state = useData(`creators:all:${data.start}`, (source) =>
    source.getCreators(data.range, 5),
  );
  if (state.status !== 'ready')
    return (
      <p className="prose">
        {state.status === 'loading' ? 'Loading…' : 'Creators couldn’t be read.'}
      </p>
    );
  const { top, others, totalMs } = state.data;
  const topMs = top.reduce((a, c) => a + c.ms, 0);
  return (
    <div className="drill">
      <section className="hero hero-feeds" aria-label="Creators">
        <div className="hero-figure">
          <Figure value={share(topMs / (totalMs || 1))} size="display" />
        </div>
        <div className="hero-side">
          <p className="hero-sentence">
            of your feed time went to {top.length} creators. The rest was spread across{' '}
            {others.toLocaleString('en-GB')} others.
          </p>
        </div>
      </section>
      <div className="panel">
        <h2 className="panel-title">Top {top.length} by time</h2>
        <BarList
          label="Top creators by time"
          format={duration}
          rows={top.map((c) => ({
            key: `${c.platform}:${c.handle}`,
            label: (
              <span className="barlist-label-stack">
                <span className="mono-handle">{c.handle}</span>
                <span className="barlist-label-sub">{PLATFORM_LABELS[c.platform]}</span>
              </span>
            ),
            value: c.ms,
          }))}
        />
      </div>
      <Notice title="Handles are kept for 30 days">
        They’re stored only to work out this list, and are deleted with the rest of the raw events.
        Weekly totals stay.
      </Notice>
    </div>
  );
}

function FormatsDrill({ data }: { data: FeedsData }) {
  const now = totals(data.feeds);
  const before = totals(data.before);
  const nowAll = now.attendedMs || 1;
  const beforeAll = before.attendedMs;
  const rows = FORMATS.filter(
    (f) => (now.msByFormat[f] ?? 0) > 0 || (before.msByFormat[f] ?? 0) > 0,
  ).map((f) => ({
    f,
    value: (now.msByFormat[f] ?? 0) / nowAll,
    previous: beforeAll ? (before.msByFormat[f] ?? 0) / beforeAll : undefined,
  }));
  const moves = [...rows]
    .filter((r) => r.previous !== undefined)
    .sort((a, b) => Math.abs(b.value - (b.previous ?? 0)) - Math.abs(a.value - (a.previous ?? 0)));
  const rest = Math.max(
    0,
    ...moves.slice(2).map((r) => Math.round(Math.abs(r.value - (r.previous ?? 0)) * 100)),
  );
  return (
    <div className="drill drill-grid">
      <div className="panel">
        <h2 className="panel-title">Feed time by format</h2>
        <BarList
          label="Formats this week, with last week marked"
          rows={rows.map((r) => ({
            key: r.f,
            label: formatName(r.f),
            value: r.value,
            ...(r.previous !== undefined ? { previous: r.previous } : {}),
          }))}
        />
        {beforeAll > 0 && (
          <p className="panel-foot legend-inline">
            <span className="prev-key" aria-hidden="true" /> Last week
          </p>
        )}
      </div>
      {moves.length > 0 && (
        <div className="panel">
          <h2 className="panel-title">What moved</h2>
          <ul className="moves">
            {moves.slice(0, 2).map((r) => (
              <li key={r.f}>
                <span>{formatName(r.f)}</span>
                <DeltaTag delta={shareDelta(r.value, r.previous ?? 0)} />
              </li>
            ))}
            {moves.length > 2 && (
              <li>
                <span>Everything else</span>
                <span className="delta">
                  within {rest} {rest === 1 ? 'pt' : 'pts'}
                </span>
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

function HoursDrill({ data }: { data: FeedsData }) {
  const bedtimeIndex = (Math.floor(data.settings.bedtimeMinute / 60) - 4 + 24) % 24;
  const week = fromRollover(totals(data.feeds).msByHour);
  const rows = weekDays(data.start).map((day) =>
    fromRollover(totals(forDay(data.feeds, day)).msByHour),
  );
  return (
    <div className="drill">
      <div className="panel">
        <h2 className="panel-title">Feed time by hour, all week</h2>
        <HourStrip values={week} bedtimeIndex={bedtimeIndex} />
      </div>
      <div className="panel">
        <h2 className="panel-title">Day by hour</h2>
        <Heatmap rows={rows} bedtimeIndex={bedtimeIndex} />
      </div>
      <p className="panel-foot">
        Days roll over at 04:00, so a session that runs past midnight counts towards the day it
        started.
      </p>
    </div>
  );
}

const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

function SessionsDrill({ data }: { data: FeedsData }) {
  const state = useData(`sessions:${data.start}`, (source) => source.getSessions(data.range));
  if (state.status !== 'ready')
    return (
      <p className="prose">
        {state.status === 'loading' ? 'Loading…' : 'Sessions couldn’t be read.'}
      </p>
    );
  const tz = data.settings.timeZone;
  const sessions = [...state.data].sort((a, b) => b.attendedMs - a.attendedMs);
  const save = () => {
    const header = [
      'day',
      'platform',
      'start',
      'end',
      'minutes',
      'posts',
      'chosen_share',
      'intention',
    ];
    const lines = sessions.map((s) =>
      [
        s.day,
        s.platform,
        clockAt(s.startedAt, tz),
        clockAt(s.endedAt, tz),
        String(Math.round(s.attendedMs / 60_000)),
        String(s.posts),
        s.chosenShare === null ? '' : s.chosenShare.toFixed(2),
        s.intention ?? '',
      ]
        .map(csvCell)
        .join(','),
    );
    const url = URL.createObjectURL(
      new Blob([[header.join(','), ...lines].join('\n')], { type: 'text/csv' }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = `neuralfeed-sessions-${data.start}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="drill">
      <div className="panel panel-flush">
        <table className="sessions">
          <caption className="visually-hidden">Longest feed sessions this week</caption>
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
            {sessions.slice(0, 15).map((s) => {
              const dayIndex = weekDays(data.start).indexOf(s.day);
              const when = `${clockAt(s.startedAt, tz)}–${clockAt(s.endedAt, tz)}`;
              return (
                <tr key={s.id}>
                  <td>
                    {WEEKDAYS[dayIndex] ?? ''}{' '}
                    <span className="muted">{shortDate(s.day).split(' ')[0]}</span>
                    <span className="sessions-time-inline clock">{when}</span>
                  </td>
                  <td>
                    <PlatformName id={s.platform} />
                    <span className="sessions-meta-inline">
                      {s.chosenShare === null
                        ? 'No posts'
                        : `${share(s.chosenShare)} chosen for you`}{' '}
                      · {s.intention ? INTENTION_LABELS[s.intention] : 'Not asked'}
                    </span>
                  </td>
                  <td className="num clock col-hide-sm">{when}</td>
                  <td className="num">{duration(s.attendedMs)}</td>
                  <td className="num col-hide-sm">{s.posts}</td>
                  <td className="col-hide-sm">
                    {s.chosenShare !== null && (
                      <span className="sessions-share">
                        <ShareBar chosen={s.chosenShare} size="sm" showLegend={false} />
                        <span className="num">{share(s.chosenShare)}</span>
                      </span>
                    )}
                  </td>
                  <td className="col-hide-sm">
                    {s.intention ? (
                      <span className="chip">{INTENTION_LABELS[s.intention]}</span>
                    ) : (
                      <span className="muted">Not asked</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="panel-foot">
        The {Math.min(15, sessions.length)} longest of {sessions.length} sessions. A session ends
        after 5 minutes away from the feed.
      </p>
      {sessions.length > 0 && (
        <Button variant="quiet" icon="download" onClick={save}>
          Export sessions as CSV
        </Button>
      )}
    </div>
  );
}
