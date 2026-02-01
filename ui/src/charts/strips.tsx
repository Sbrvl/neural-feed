import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { scaleLinear } from 'd3-scale';
import { DAY_ROLLOVER_HOUR } from '@neuralfeed/core/time';
import { clock, duration, hourLabel } from '../format';
import { MODE_INFO, modeColor, type DaySpan } from '../modes';
import { grow, useWidth, WEEKDAYS } from './useWidth';

/*
 * Day strips: hand-built SVG on d3-scale (D37). One day runs from 04:00 to 04:00 and every
 * position is minutes after the rollover. Rules: docs/design/system.md, "Data visualisation".
 */

const DAY_MINUTES = 1440;
/** The visible window starts at 08:00 by default. */
const DEFAULT_FROM = 240;

/** Local minute of the day (bedtime setting) to minutes after the 04:00 rollover. */
export const afterRollover = (localMinute: number): number =>
  (localMinute - DAY_ROLLOVER_HOUR * 60 + DAY_MINUTES) % DAY_MINUTES;

/** 23:00, core's DEFAULT_BEDTIME_MINUTE (rollup/clock imports zod, so it is not imported here). */
const DEFAULT_BEDTIME = afterRollover(23 * 60);

export interface Range {
  from: number;
  to: number;
}

export const spanText = (s: DaySpan, day?: string): string =>
  `${day ? day + ' · ' : ''}${MODE_INFO[s.mode].name} · ${s.site} · ${clock(s.start)}–${clock(s.end)} · ${duration((s.end - s.start) * 60_000)}`;

/** Arrow keys move between spans; Home and End jump to the ends. The next index, or null. */
export function stepIndex(key: string, i: number, n: number): number | null {
  if (key === 'ArrowRight') return Math.min(n - 1, i + 1);
  if (key === 'ArrowLeft') return Math.max(0, i - 1);
  if (key === 'Home') return 0;
  if (key === 'End') return n - 1;
  return null;
}

function Tip({ x, width, children }: { x: number; width: number; children: ReactNode }) {
  // Kept inside the figure: anchored left, centre or right depending on where the span sits.
  const align = x < 120 ? 'start' : x > width - 120 ? 'end' : 'middle';
  return (
    <span className={`chart-tip chart-tip-${align}`} style={{ left: x }} role="status">
      {children}
    </span>
  );
}

/**
 * One day as a strip, one colour per mode. Spans are a roving-tabindex list. With `onRange` the
 * strip scrubs: drag across it, or Shift and the arrow keys; Escape clears.
 */
export function DayStrip({
  spans,
  now,
  height = 40,
  axis = true,
  bedtime = DEFAULT_BEDTIME,
  label,
  from = DEFAULT_FROM,
  to = DAY_MINUTES,
  ghost,
  range,
  onRange,
}: {
  spans: readonly DaySpan[];
  /** Minutes after 04:00; later time is drawn as not yet happened. */
  now?: number;
  height?: number;
  axis?: boolean;
  /** Minutes after 04:00 (see afterRollover). */
  bedtime?: number;
  label: string;
  from?: number;
  to?: number;
  /** A typical day, drawn at 25% behind this one. */
  ghost?: readonly DaySpan[];
  range?: Range | null;
  onRange?: (range: Range | null) => void;
}) {
  const [ref, w] = useWidth<HTMLElement>();
  const [active, setActive] = useState<number | null>(null);
  const [anchor, setAnchor] = useState<number | null>(null);
  const drag = useRef<number | null>(null);
  const x = scaleLinear().domain([from, to]).range([0, w]);
  const step = w < 420 ? 480 : 240;
  const ticks = [from];
  for (let m = Math.ceil((from + 1) / step) * step; m < to; m += step) ticks.push(m);
  // A cropped strip ends at now + 1 h; the now label marks that end instead.
  if (to % 60 === 0) ticks.push(to);
  const shown = spans.filter((s) => s.end > from);
  const minuteAt = (clientX: number) => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return from;
    const m = x.invert(clientX - box.left);
    return Math.round(Math.max(from, Math.min(now ?? to, m)) / 5) * 5;
  };
  const onKey = (e: KeyboardEvent<SVGRectElement>, i: number) => {
    if (e.key === 'Escape' && range) {
      onRange?.(null);
      setAnchor(null);
      return;
    }
    const next = stepIndex(e.key, i, shown.length);
    if (next === null) return;
    e.preventDefault();
    setActive(next);
    const sibling = e.currentTarget.parentNode?.children[next];
    if (sibling instanceof SVGElement) sibling.focus();
    if (e.shiftKey && onRange) {
      const a = anchor ?? i;
      setAnchor(a);
      const lo = shown[Math.min(a, next)];
      const hi = shown[Math.max(a, next)];
      if (lo && hi) onRange({ from: lo.start, to: hi.end });
    }
  };
  const tip = active !== null ? shown[active] : undefined;
  return (
    <figure className={`daystrip${onRange ? ' is-scrubbable' : ''}`} ref={ref}>
      {w > 0 && (
        <svg
          width={w}
          height={height + (axis ? 22 : 0)}
          aria-label={label}
          role="group"
          onPointerDown={(e) => {
            if (!onRange) return;
            if (e.target instanceof Element) e.target.setPointerCapture(e.pointerId);
            drag.current = minuteAt(e.clientX);
          }}
          onPointerMove={(e) => {
            if (drag.current === null || !onRange) return;
            const m = minuteAt(e.clientX);
            if (Math.abs(m - drag.current) >= 10)
              onRange({ from: Math.min(drag.current, m), to: Math.max(drag.current, m) });
          }}
          onPointerUp={() => {
            drag.current = null;
          }}
        >
          <rect x={0} y={0} width={w} height={height} rx={6} className="daystrip-track" />
          {ghost
            ?.filter((s) => s.end > from && s.start < to)
            .map((s, i) => {
              const x0 = x(Math.max(from, s.start));
              return (
                <rect
                  key={`g${i}`}
                  className="daystrip-ghost"
                  x={x0}
                  y={0}
                  width={Math.max(1.5, x(Math.min(to, s.end)) - x0 - 1)}
                  height={height}
                />
              );
            })}
          {now !== undefined && now < to && (
            <rect x={x(now)} y={0} width={w - x(now)} height={height} className="daystrip-future" />
          )}
          <g role="list">
            {shown.map((s, i) => {
              const x0 = x(Math.max(from, s.start));
              return (
                <rect
                  key={i}
                  role="listitem"
                  aria-label={spanText(s)}
                  tabIndex={i === (active ?? shown.length - 1) ? 0 : -1}
                  className="daystrip-span"
                  style={{ ...grow(i), fill: modeColor(s.mode) }}
                  x={x0}
                  y={0}
                  width={Math.max(1.5, x(s.end) - x0 - 1)}
                  height={height}
                  onFocus={() => {
                    setActive(i);
                  }}
                  onBlur={() => {
                    setActive(null);
                  }}
                  onPointerEnter={() => {
                    setActive(i);
                  }}
                  onPointerLeave={() => {
                    setActive(null);
                  }}
                  onKeyDown={(e) => {
                    onKey(e, i);
                  }}
                />
              );
            })}
          </g>
          {range && (
            <g className="daystrip-range" aria-hidden="true">
              <rect x={0} y={0} width={x(range.from)} height={height} className="daystrip-dim" />
              <rect
                x={x(range.to)}
                y={0}
                width={Math.max(0, w - x(range.to))}
                height={height}
                className="daystrip-dim"
              />
              <rect
                x={x(range.from) + 0.5}
                y={0.5}
                width={Math.max(0, x(range.to) - x(range.from) - 1)}
                height={height - 1}
                rx={4}
                className="daystrip-range-box"
              />
            </g>
          )}
          {bedtime > from && bedtime < to && (
            <g
              className="daystrip-bedtime"
              transform={`translate(${Math.round(x(bedtime)) + 0.5},0)`}
            >
              <line y1={-2} y2={height + 2} />
            </g>
          )}
          {now !== undefined && (
            <g className="daystrip-now" transform={`translate(${Math.round(x(now)) + 0.5},0)`}>
              <line y1={-4} y2={height + 4} />
              {axis && height >= 40 && (
                <text y={height + 16} textAnchor="middle" className="daystrip-now-label">
                  {clock(now)}
                </text>
              )}
            </g>
          )}
          {axis && (
            <g className="axis" transform={`translate(0,${height + 16})`}>
              {ticks
                .filter((m) => now === undefined || height < 40 || Math.abs(x(m) - x(now)) > 36)
                .map((m) => (
                  <text
                    key={m}
                    x={x(m)}
                    textAnchor={m === from ? 'start' : m === to ? 'end' : 'middle'}
                  >
                    {hourLabel(m / 60)}
                  </text>
                ))}
            </g>
          )}
        </svg>
      )}
      {tip && (
        <Tip x={x((Math.max(from, tip.start) + tip.end) / 2)} width={w}>
          {spanText(tip)}
        </Tip>
      )}
    </figure>
  );
}

export interface Callout {
  day: number;
  span: DaySpan;
  text: string;
}

/** Seven days stacked on one shared axis, Monday first. Up and Down move between days. */
export function WeekStrips({
  days,
  highlight,
  from = DEFAULT_FROM,
  bedtime = DEFAULT_BEDTIME,
  rowH = 22,
  gap = 10,
  callout,
  interactive = true,
  notInstalled = 0,
}: {
  days: readonly (readonly DaySpan[])[];
  highlight?: number;
  /** Leading days before NeuralFeed was installed: hatched and labelled, never read as empty. */
  notInstalled?: number;
  from?: number;
  bedtime?: number;
  rowH?: number;
  gap?: number;
  /** One span outlined and labelled, such as the longest focus block. */
  callout?: Callout;
  interactive?: boolean;
}) {
  const [ref, w] = useWidth<HTMLElement>();
  const [active, setActive] = useState<[number, number] | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const hatchId = 'hatch' + useId().replace(/:/g, '');
  const labelW = 40;
  const x = scaleLinear().domain([from, DAY_MINUTES]).range([labelW, w]);
  const step = w < 520 ? 480 : 240;
  const ticks: number[] = [];
  // From the first hour shown, so 08:00 keeps its tick on a phone too.
  for (let m = from; m <= DAY_MINUTES; m += step) ticks.push(m);
  const top = callout ? 30 : 0;
  const h = top + days.length * (rowH + gap) + 16;
  const visible = days.map((spans) => spans.filter((s) => s.end > from));
  const focusAt = (d: number, i: number) => {
    setActive([d, i]);
    svg.current?.querySelector<SVGElement>(`[data-span="${d}-${i}"]`)?.focus();
  };
  const onKey = (e: KeyboardEvent<SVGRectElement>, d: number, i: number) => {
    const row = visible[d] ?? [];
    const here = row[i];
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && here) {
      e.preventDefault();
      const nd = e.key === 'ArrowUp' ? d - 1 : d + 1;
      const target = visible[nd];
      if (!target?.length) return;
      // Same time of day on the next row: the span nearest the middle of this one.
      const mid = (here.start + here.end) / 2;
      const dist = (s: DaySpan) => Math.abs((s.start + s.end) / 2 - mid);
      let best = 0;
      target.forEach((s, j) => {
        if (dist(s) < dist(target[best] ?? s)) best = j;
      });
      focusAt(nd, best);
      return;
    }
    const next = stepIndex(e.key, i, row.length);
    if (next === null) return;
    e.preventDefault();
    focusAt(d, next);
  };
  const tip = active ? visible[active[0]]?.[active[1]] : undefined;
  const firstFocusable = visible.findIndex((r) => r.length > 0);
  return (
    <figure className="weekstrips" ref={ref}>
      {w > 0 && (
        <svg
          ref={svg}
          width={w}
          height={h}
          role="group"
          aria-label="Each day of the week from 08:00 to 04:00, coloured by mode. Use the arrow keys to move between stretches."
        >
          {notInstalled > 0 && (
            <defs>
              <pattern
                id={hatchId}
                width="6"
                height="6"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(45)"
              >
                <rect width="6" height="6" className="weekstrips-hatch-bg" />
                <line x1="0" y1="0" x2="0" y2="6" className="weekstrips-hatch-line" />
              </pattern>
            </defs>
          )}
          <g transform={`translate(0,${top})`}>
            {ticks.map((m) => (
              <line
                key={m}
                className="weekstrips-tick"
                x1={x(m)}
                x2={x(m)}
                y1={0}
                y2={h - 16 - top}
              />
            ))}
            <line
              className="weekstrips-bedtime"
              x1={x(bedtime)}
              x2={x(bedtime)}
              y1={-2}
              y2={h - 16 - top}
            />
            {visible.map((spans, d) => (
              <g
                key={d}
                transform={`translate(0,${d * (rowH + gap)})`}
                className={d === highlight ? 'is-highlight' : undefined}
                {...(interactive &&
                  spans.length > 0 && { role: 'list', 'aria-label': WEEKDAYS[d] })}
              >
                <text className="weekstrips-day" x={0} y={rowH / 2} dy="0.35em" aria-hidden="true">
                  {WEEKDAYS[d]}
                </text>
                <rect
                  x={labelW}
                  y={0}
                  width={w - labelW}
                  height={rowH}
                  rx={4}
                  className="daystrip-track"
                  style={d < notInstalled ? { fill: `url(#${hatchId})` } : undefined}
                />
                {d < notInstalled && (
                  <text className="weekstrips-note" x={labelW + 8} y={rowH / 2} dy="0.35em">
                    Not installed yet
                  </text>
                )}
                {spans.map((s, i) => {
                  const x0 = x(Math.max(from, s.start));
                  const isActive = active?.[0] === d && active[1] === i;
                  const focusable = active ? isActive : d === firstFocusable && i === 0;
                  return (
                    <rect
                      key={i}
                      data-span={`${d}-${i}`}
                      className="daystrip-span"
                      style={{ ...grow(d * 2 + i * 0.25), fill: modeColor(s.mode) }}
                      x={x0}
                      y={0}
                      width={Math.max(1.5, x(s.end) - x0 - 1)}
                      height={rowH}
                      {...(interactive && {
                        role: 'listitem',
                        'aria-label': spanText(s, WEEKDAYS[d]),
                        tabIndex: focusable ? 0 : -1,
                        onFocus: () => {
                          setActive([d, i]);
                        },
                        onBlur: () => {
                          setActive(null);
                        },
                        onPointerEnter: () => {
                          setActive([d, i]);
                        },
                        onPointerLeave: () => {
                          setActive(null);
                        },
                        onKeyDown: (e: KeyboardEvent<SVGRectElement>) => {
                          onKey(e, d, i);
                        },
                      })}
                    />
                  );
                })}
              </g>
            ))}
            {callout && (
              <g className="weekstrips-callout" aria-hidden="true">
                <rect
                  x={x(callout.span.start) - 3}
                  y={callout.day * (rowH + gap) - 3}
                  width={x(callout.span.end) - x(callout.span.start) + 5}
                  height={rowH + 6}
                  rx={6}
                />
                <line
                  x1={x(callout.span.start) + 1}
                  x2={x(callout.span.start) + 1}
                  y1={callout.day * (rowH + gap) - 3}
                  y2={-14}
                />
                <text x={x(callout.span.start) + 1} y={-20}>
                  {callout.text}
                </text>
              </g>
            )}
          </g>
          <g className="axis" transform={`translate(0,${h - 2})`}>
            {ticks.map((m) => (
              <text key={m} x={x(m)} textAnchor={m === DAY_MINUTES ? 'end' : 'middle'}>
                {hourLabel(m / 60)}
              </text>
            ))}
          </g>
        </svg>
      )}
      {tip && active && (
        <Tip x={x((Math.max(from, tip.start) + tip.end) / 2)} width={w}>
          {spanText(tip, WEEKDAYS[active[0]])}
        </Tip>
      )}
    </figure>
  );
}
