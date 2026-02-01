import type { CSSProperties } from 'react';
import { scaleBand, scaleLinear } from 'd3-scale';
import { arc, area, curveLinear, line } from 'd3-shape';
import { DAY_ROLLOVER_HOUR } from '@neuralfeed/core/time';
import { hourLabel, share } from '../format';
import { modeColor, type DaySpan } from '../modes';
import type { FeedDay } from './daytime';
import { grow, useWidth, WEEKDAYS } from './useWidth';

const toMinutes = (ms: number) => Math.round(ms / 60_000);

/** A rollup's msByHour (local hours 0 to 23) reordered to start at the 04:00 rollover. */
export const fromRollover = (byLocalHour: readonly number[]): number[] =>
  byLocalHour.map((_, i) => byLocalHour[(i + DAY_ROLLOVER_HOUR) % 24] ?? 0);

/**
 * Hour of day: 24 columns from 04:00, ink on track, the after-bedtime hours shaded and the
 * peak labelled. `values` are ms per hour from the rollover; `bedtimeIndex` counts from it too.
 */
export function HourStrip({
  values,
  bedtimeIndex,
  height = 112,
  label = 'Feed time by hour',
}: {
  values: readonly number[];
  bedtimeIndex: number;
  height?: number;
  label?: string;
}) {
  const [ref, w] = useWidth<HTMLElement>();
  // No data yet draws the same empty day as 24 quiet hours.
  const mins = values.length > 0 ? values.map(toMinutes) : Array<number>(24).fill(0);
  const x = scaleBand<number>()
    .domain(mins.map((_, i) => i))
    .range([0, w])
    .paddingInner(0.18);
  const max = Math.max(0, ...mins);
  const y = scaleLinear()
    .domain([0, max || 1])
    .range([0, height - 18]);
  const peak = mins.indexOf(max);
  const bx = (x(bedtimeIndex) ?? w) - (x.step() * x.paddingInner()) / 2;
  const peakX = (x(peak) ?? 0) + x.bandwidth() / 2;
  return (
    <figure className="hours" ref={ref}>
      {w > 0 && (
        <svg
          width={w}
          height={height + 22}
          role="img"
          aria-label={
            max > 0
              ? `${label}. Most at ${hourLabel(peak)}, ${max} minutes.`
              : `${label}. No time yet.`
          }
        >
          <rect x={bx} y={0} width={Math.max(0, w - bx)} height={height} className="hours-late" />
          {/* A narrow band stacks its label inside itself, so it never runs into the peak's figure. */}
          {w - bx >= 96 ? (
            <text x={w - 6} y={14} textAnchor="end" className="hours-late-label">
              After bedtime
            </text>
          ) : (
            <text x={bx + 5} y={14} className="hours-late-label">
              <tspan x={bx + 5}>After</tspan>
              <tspan x={bx + 5} dy={13}>
                bedtime
              </tspan>
            </text>
          )}
          {mins.map((m, i) => {
            const h = m ? Math.max(2, y(m)) : 0;
            return (
              <rect
                key={i}
                className="hours-bar"
                style={grow(i)}
                x={x(i)}
                y={height - h}
                width={x.bandwidth()}
                height={h}
                rx={1.5}
              >
                <title>{`${hourLabel(i)}: ${m} min`}</title>
              </rect>
            );
          })}
          {max > 0 && (
            <text x={peakX} y={height - y(max) - 6} textAnchor="middle" className="hours-peak">
              {max}
            </text>
          )}
          <line className="axis-line" x1={0} x2={w} y1={height + 0.5} y2={height + 0.5} />
          <g className="axis" transform={`translate(0,${height + 16})`}>
            {[0, 4, 8, 12, 16, 20].map((i) => (
              <text key={i} x={x(i) ?? 0} textAnchor="start">
                {hourLabel(i)}
              </text>
            ))}
          </g>
        </svg>
      )}
    </figure>
  );
}

/**
 * Day by hour: a 7 by 24 grid of ink tints, Monday first, hours from the 04:00 rollover. Any
 * minute at all starts at a visible tint, so a quiet hour never looks like an empty one.
 */
export function Heatmap({
  rows,
  bedtimeIndex,
  label = 'Feed minutes by day and hour',
}: {
  /** Seven rows of 24 values in ms, hours from the rollover. */
  rows: readonly (readonly number[])[];
  bedtimeIndex: number;
  label?: string;
}) {
  const mins = rows.map((r) => r.map(toMinutes));
  const max = Math.max(1, ...mins.flat());
  return (
    <>
      <div className="heat" role="table" aria-label={label}>
        <div role="row" className="heat-row heat-axis">
          <span role="columnheader" className="heat-day">
            <span className="visually-hidden">Day</span>
          </span>
          {Array.from({ length: 24 }, (_, h) => (
            <span role="columnheader" key={h} className="heat-hour">
              {h % 4 === 0 ? (
                hourLabel(h).slice(0, 2)
              ) : (
                <span className="visually-hidden">{hourLabel(h)}</span>
              )}
            </span>
          ))}
        </div>
        {mins.map((row, d) => (
          <div role="row" key={d} className="heat-row">
            <span role="rowheader" className="heat-day">
              {WEEKDAYS[d]}
            </span>
            {row.map((m, h) => (
              <span
                role="cell"
                key={h}
                className={`heat-cell${m === 0 ? ' is-zero' : ''}${h >= bedtimeIndex ? ' is-late' : ''}`}
                style={{ '--v': m / max } as CSSProperties}
                title={`${WEEKDAYS[d] ?? ''} ${hourLabel(h)}: ${m} min`}
              >
                <span className="visually-hidden">{m} min</span>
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
        <span>to</span>
        <span>{max} min in an hour</span>
        <span className="heat-late-key">
          <span className="heat-late-swatch" /> After bedtime
        </span>
      </div>
    </>
  );
}

/** One value over the weeks so far: a line, a quiet area and the latest point. */
export function Sparkline({
  values,
  labels,
  format = share,
  height = 56,
}: {
  values: readonly number[];
  labels: readonly string[];
  format?: (value: number) => string;
  height?: number;
}) {
  const [ref, w] = useWidth<HTMLElement>();
  const pad = 4;
  const x = scaleLinear()
    .domain([0, Math.max(1, values.length - 1)])
    .range([pad, w - pad]);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const spread = hi - lo || Math.abs(hi) || 1;
  const y = scaleLinear()
    .domain([lo - spread * 0.25, hi + spread * 0.15])
    .range([height - pad, pad]);
  const pts = values.map((v, i): [number, number] => [x(i), y(v)]);
  // Straight segments: weekly values, nothing in between to interpolate.
  const d = line().curve(curveLinear)(pts) ?? '';
  const a = area().curve(curveLinear).y0(height)(pts) ?? '';
  const last = pts[pts.length - 1];
  return (
    <figure className="trend" ref={ref}>
      {w > 0 && last && (
        <svg
          width={w}
          height={height}
          role="img"
          aria-label={labels.map((l, i) => `${l} ${format(values[i] ?? 0)}`).join(', ')}
        >
          <path d={a} className="trend-area" />
          <path d={d} className="trend-line" pathLength={1} />
          {pts.slice(0, -1).map(([px, py], i) => (
            <circle key={i} cx={px} cy={py} r={1.75} className="trend-dot" />
          ))}
          <circle cx={last[0]} cy={last[1]} r={3.5} className="trend-last" />
        </svg>
      )}
    </figure>
  );
}

/** Today's modes as a ring, clockwise from 04:00; "now" is a dot where the day has reached. */
export function ModeRing({
  day,
  spans,
  size = 32,
  stroke = 4,
  now,
}: {
  day: FeedDay;
  spans: readonly DaySpan[];
  size?: number;
  stroke?: number;
  now?: number;
}) {
  const r = (size - stroke) / 2;
  const c = size / 2;
  const turn = (t: number) => ((t - day.start) / (day.end - day.start)) * Math.PI * 2;
  const arcFor = arc<DaySpan>()
    .innerRadius(r - stroke / 2)
    .outerRadius(r + stroke / 2)
    .startAngle((s) => turn(s.start))
    // At least 4 minutes of arc, so a short stretch still shows.
    .endAngle((s) => turn(Math.max(s.start + 240_000, s.end)))
    .padAngle(0.012);
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className="modering"
      aria-hidden="true"
    >
      <circle cx={c} cy={c} r={r} className="modering-track" strokeWidth={stroke} fill="none" />
      <g transform={`translate(${c},${c})`}>
        {spans.map((s, i) => (
          <path key={i} d={arcFor(s) ?? ''} style={{ fill: modeColor(s.mode) }} />
        ))}
        {now !== undefined && (
          <circle
            className="modering-now"
            cx={Math.sin(turn(now)) * r}
            cy={-Math.cos(turn(now)) * r}
            r={Math.max(1.5, stroke * 0.42)}
          />
        )}
      </g>
    </svg>
  );
}
