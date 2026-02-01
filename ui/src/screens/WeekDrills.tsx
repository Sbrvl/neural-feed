import { type DailyRollup } from '@neuralfeed/core/domain';
import { TOPIC_IDS, TOPICS } from '@neuralfeed/core/taxonomy';
import { addDays } from '@neuralfeed/core/time';
import { BarList } from '../charts/bars';
import { Sparkline } from '../charts/time';
import { WEEKDAYS } from '../charts/useWidth';
import { duration, share } from '../format';
import { MODE_INFO, MODES, isActiveMode, modeColor, spanMs } from '../modes';
import { Tile } from '../primitives/Card';
import { Segmented } from '../primitives/Segmented';
import { DEFINITIONS } from '../dashboard/copy';
import { isoWeek, rangeLabel, shortDate, summarise, totals, weekDays } from '../dashboard/model';
import { Crumbs, PageHeader, SpanRow } from '../dashboard/parts';
import { navigate } from '../dashboard/router';
import {
  type WeekData,
  DRILLS,
  type WeekDrill,
  both,
  countDelta,
  dash,
  figures,
} from './week-data';

// The Week drill-downs, loaded only when one is opened.

/* ---------- Drill-downs ---------- */

const ptsDelta = (now: number, before: number) => {
  const d = Math.round(now * 100) - Math.round(before * 100);
  return d === 0
    ? 'same'
    : `${d > 0 ? '+' : '−'}${String(Math.abs(d))} ${Math.abs(d) === 1 ? 'pt' : 'pts'}`;
};

export default function Drill({ id, data }: { id: WeekDrill; data: WeekData }) {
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
