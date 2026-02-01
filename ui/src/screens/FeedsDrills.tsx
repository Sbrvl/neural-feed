import { FORMATS } from '@neuralfeed/core/constants';
import { PLATFORM_LABELS } from '@neuralfeed/core/labels';
import { BarList, ShareBar } from '../charts/bars';
import { clockAt } from '../charts/daytime';
import { fromRollover, Heatmap, HourStrip } from '../charts/time';
import { WEEKDAYS } from '../charts/useWidth';
import { useData } from '../data';
import { duration, share, shareDelta } from '../format';
import { PlatformName } from '../marks/SiteMark';
import { Button } from '../primitives/Button';
import { DeltaTag, Figure } from '../primitives/Figure';
import { Segmented } from '../primitives/Segmented';
import { Notice } from '../primitives/States';
import { INTENTION_LABELS } from '../dashboard/labels';
import { forDay, rangeLabel, shortDate, totals, weekDays } from '../dashboard/model';
import { Crumbs, PageHeader } from '../dashboard/parts';
import { navigate } from '../dashboard/router';
import { type FeedsData, DRILLS, formatName, type FeedDrill } from './feeds-data';

// The Feeds drill-downs, loaded only when one is opened.

/* ---------- Drill-downs ---------- */

export default function FeedDrillView({ id, data }: { id: FeedDrill; data: FeedsData }) {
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
