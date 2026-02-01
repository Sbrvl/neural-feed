import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { scaleLinear } from 'd3-scale';
import { duration } from '../format';
import { clipSpans, MODE_INFO, modeColor, msByMode, spanMs, type DaySpan } from '../modes';
import { clockAt, hourTicks, localInstant, type FeedDay } from './daytime';
import { grow, useWidth, WEEKDAYS } from './useWidth';

/*
 * Day strips: hand-built SVG on d3-scale (D37). A day runs from 04:00 to the next 04:00 in
 * absolute time, so daylight-saving days draw their true 23 or 25 hours. Rules:
 * docs/design/system.md, "Data visualisation".
 */

const FIVE_MINUTES = 300_000;
/** 23:00, core's DEFAULT_BEDTIME_MINUTE (rollup/clock imports zod, so it is not imported here). */
export const DEFAULT_BEDTIME_MINUTE = 23 * 60;
/** The visible window starts at 08:00 local. */
const windowStart = (day: FeedDay) => localInstant(day, 8 * 60) ?? day.start;

/** A selected stretch, in epoch ms. */
export interface Range {
  from: number;
  to: number;
}

export const spanText = (s: DaySpan, timeZone: string, day?: string): string =>
  `${day ? day + ' · ' : ''}${MODE_INFO[s.mode].name} · ${s.site} · ${clockAt(s.start, timeZone)}–${clockAt(s.end, timeZone)} · ${duration(spanMs(s))}`;

/** ", mostly Create": the mode with the most time, or nothing when no time is tracked. */
function mostly(spans: readonly DaySpan[]): string {
  const totals = Object.entries(msByMode(spans)) as [DaySpan['mode'], number][];
  const [lead, ms] = totals.reduce((a, b) => (b[1] > a[1] ? b : a));
  return ms > 0 ? `, mostly ${MODE_INFO[lead].name}` : '';
}

/** "Mon: 3 h 20 min, mostly Create": one day of the week, for screen readers. */
const daySummary = (name: string, spans: readonly DaySpan[]): string => {
  const total = spans.reduce((sum, s) => sum + spanMs(s), 0);
  return total > 0 ? `${name}: ${duration(total)}${mostly(spans)}` : `${name}: nothing tracked`;
};

/** "Selected 14:20 to 15:05: 45 min, mostly Create", for the live region. */
export const rangeText = (range: Range, spans: readonly DaySpan[], timeZone: string): string =>
  `Selected ${clockAt(range.from, timeZone)} to ${clockAt(range.to, timeZone)}: ${duration(range.to - range.from)}${mostly(clipSpans(spans, range.from, range.to))}`;

/** Arrow keys move between spans; Home and End jump to the ends. The next index, or null. */
export function stepIndex(key: string, i: number, n: number): number | null {
  if (key === 'ArrowRight') return Math.min(n - 1, i + 1);
  if (key === 'ArrowLeft') return Math.max(0, i - 1);
  if (key === 'Home') return 0;
  if (key === 'End') return n - 1;
  return null;
}

/** Hover text. Not a live region: the hovered span points to it with aria-describedby instead. */
function Tip({
  id,
  x,
  width,
  children,
}: {
  id: string;
  x: number;
  width: number;
  children: ReactNode;
}) {
  // Kept inside the figure: anchored left, centre or right depending on where the span sits.
  const align = x < 120 ? 'start' : x > width - 120 ? 'end' : 'middle';
  return (
    <span id={id} className={`chart-tip chart-tip-${align}`} style={{ left: x }}>
      {children}
    </span>
  );
}

/** The ids a span's aria-describedby lists, or undefined for none. */
const describedBy = (...ids: (string | false | undefined)[]) =>
  ids.filter(Boolean).join(' ') || undefined;

/**
 * One day as a strip, one colour per mode. Spans are a roving-tabindex list. With `onRange` the
 * strip scrubs: drag across it, or Shift and the arrow keys; Escape clears.
 */
export function DayStrip({
  day,
  spans,
  now,
  height = 40,
  axis = true,
  bedtimeMinute = DEFAULT_BEDTIME_MINUTE,
  label,
  from = windowStart(day),
  to = day.end,
  ghost,
  range,
  onRange,
}: {
  day: FeedDay;
  spans: readonly DaySpan[];
  /** Later time is drawn as not yet happened. */
  now?: number;
  height?: number;
  axis?: boolean;
  /** Local minute bedtime starts (23:00 is 1380). */
  bedtimeMinute?: number;
  label: string;
  /** Visible window, epoch ms; 08:00 to the end of the day by default. */
  from?: number;
  to?: number;
  /** A typical day, mapped onto this day's times, drawn at 25% behind it. */
  ghost?: readonly DaySpan[];
  range?: Range | null;
  onRange?: (range: Range | null) => void;
}) {
  const [ref, w] = useWidth<HTMLElement>();
  const hintId = useId();
  const tipId = useId();
  const [active, setActive] = useState<number | null>(null);
  const [hovered, setHovered] = useState(false);
  /** The span with keyboard focus; its ring is drawn above the dim layer. */
  const [ring, setRing] = useState<number | null>(null);
  const [anchor, setAnchor] = useState<number | null>(null);
  const drag = useRef<number | null>(null);
  const pointerDown = useRef(false);
  const endDrag = () => {
    drag.current = null;
    pointerDown.current = false;
  };
  const x = scaleLinear().domain([from, to]).range([0, w]);
  const tz = day.timeZone;
  const bedtime = localInstant(day, bedtimeMinute);
  const ticks = [
    ...new Set([
      from,
      ...hourTicks(day, from, to, w < 420 ? 8 : 4),
      ...(to === day.end ? [to] : []),
    ]),
  ];
  const shown = spans.filter((s) => s.end > from && s.end > s.start);
  const instantAt = (clientX: number) => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return from;
    const t = Math.max(from, Math.min(now ?? to, x.invert(clientX - box.left)));
    return day.start + Math.round((t - day.start) / FIVE_MINUTES) * FIVE_MINUTES;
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
      // Kept to the visible window, so a span crossing 08:00 never selects time off the strip.
      if (lo && hi) onRange({ from: Math.max(from, lo.start), to: Math.min(to, hi.end) });
    } else {
      setAnchor(null);
    }
  };
  const tip = active !== null ? shown[active] : undefined;
  // A range drawn on this strip never runs past the visible window.
  const shownRange =
    range && range.to > from && range.from < to
      ? { from: Math.max(from, range.from), to: Math.min(to, range.to) }
      : null;
  return (
    <figure className={`daystrip${onRange ? ' is-scrubbable' : ''}`} ref={ref}>
      {w > 0 && (
        <svg
          width={w}
          height={height + (axis ? 22 : 0)}
          aria-label={label}
          role="group"
          onPointerDown={(e) => {
            pointerDown.current = true;
            if (!onRange) return;
            if (e.target instanceof Element) e.target.setPointerCapture(e.pointerId);
            drag.current = instantAt(e.clientX);
          }}
          onPointerMove={(e) => {
            if (drag.current === null || !onRange) return;
            const t = instantAt(e.clientX);
            if (Math.abs(t - drag.current) >= 2 * FIVE_MINUTES)
              onRange({ from: Math.min(drag.current, t), to: Math.max(drag.current, t) });
          }}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onLostPointerCapture={endDrag}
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
                  aria-label={spanText(s, tz)}
                  aria-describedby={describedBy(
                    onRange && hintId,
                    hovered && active === i && tipId,
                  )}
                  tabIndex={i === (active ?? shown.length - 1) ? 0 : -1}
                  className="daystrip-span"
                  style={{ ...grow(i), fill: modeColor(s.mode) }}
                  x={x0}
                  y={0}
                  width={Math.max(1.5, x(s.end) - x0 - 1)}
                  height={height}
                  onFocus={() => {
                    setActive(i);
                    if (!pointerDown.current) setRing(i);
                  }}
                  onBlur={() => {
                    setActive(null);
                    setRing(null);
                  }}
                  onPointerEnter={() => {
                    setActive(i);
                    setHovered(true);
                  }}
                  onPointerLeave={() => {
                    setActive(null);
                    setHovered(false);
                  }}
                  onKeyDown={(e) => {
                    onKey(e, i);
                  }}
                />
              );
            })}
          </g>
          {shownRange && (
            <g className="daystrip-range" aria-hidden="true">
              <rect
                x={0}
                y={0}
                width={x(shownRange.from)}
                height={height}
                className="daystrip-dim"
              />
              <rect
                x={x(shownRange.to)}
                y={0}
                width={Math.max(0, w - x(shownRange.to))}
                height={height}
                className="daystrip-dim"
              />
              <rect
                x={x(shownRange.from) + 0.5}
                y={0.5}
                width={Math.max(0, x(shownRange.to) - x(shownRange.from) - 1)}
                height={height - 1}
                rx={4}
                className="daystrip-range-box"
              />
            </g>
          )}
          {ring !== null && shown[ring] && (
            <rect
              className="daystrip-focus"
              aria-hidden="true"
              x={x(Math.max(from, shown[ring].start))}
              y={0}
              width={Math.max(1.5, x(shown[ring].end) - x(Math.max(from, shown[ring].start)) - 1)}
              height={height}
            />
          )}
          {bedtime !== undefined && bedtime > from && bedtime < to && (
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
                  {clockAt(now, tz)}
                </text>
              )}
            </g>
          )}
          {axis && (
            <g className="axis" transform={`translate(0,${height + 16})`}>
              {ticks
                .filter((t) => now === undefined || height < 40 || Math.abs(x(t) - x(now)) > 36)
                .map((t) => (
                  <text
                    key={t}
                    x={x(t)}
                    textAnchor={t === from ? 'start' : t === to ? 'end' : 'middle'}
                  >
                    {clockAt(t, tz)}
                  </text>
                ))}
            </g>
          )}
        </svg>
      )}
      {tip && (
        <Tip id={tipId} x={x((Math.max(from, tip.start) + tip.end) / 2)} width={w}>
          {spanText(tip, tz)}
        </Tip>
      )}
      {onRange && (
        <>
          <p id={hintId} className="visually-hidden">
            Hold Shift and use the arrow keys to select a stretch; Escape clears it.
          </p>
          <p className="visually-hidden" aria-live="polite">
            {range ? rangeText(range, spans, tz) : ''}
          </p>
        </>
      )}
    </figure>
  );
}

export interface Callout {
  /** Index into `days`. */
  day: number;
  span: DaySpan;
  text: string;
}

export interface WeekDay {
  day: FeedDay;
  spans: readonly DaySpan[];
}

/**
 * Seven days stacked, Monday first, on one time scale from 08:00: every row has the same pixels
 * per hour, so a daylight-saving day ends an hour early or late instead of being stretched. Up
 * and Down move between days.
 */
export function WeekStrips({
  days,
  highlight,
  bedtimeMinute = DEFAULT_BEDTIME_MINUTE,
  rowH = 22,
  gap = 10,
  callout,
  interactive = true,
  notInstalled = 0,
}: {
  days: readonly WeekDay[];
  highlight?: number;
  /** Leading days before NeuralFeed was installed: hatched and labelled, never read as empty. */
  notInstalled?: number;
  bedtimeMinute?: number;
  rowH?: number;
  gap?: number;
  /** One span outlined and labelled, such as the longest focus block. */
  callout?: Callout;
  interactive?: boolean;
}) {
  const [ref, w] = useWidth<HTMLElement>();
  const [active, setActive] = useState<[number, number] | null>(null);
  const [hovered, setHovered] = useState(false);
  const tipId = useId();
  const svg = useRef<SVGSVGElement>(null);
  const hatchId = 'hatch' + useId().replace(/:/g, '');
  const labelW = 40;
  const starts = days.map((d) => windowStart(d.day));
  const longest = Math.max(1, ...days.map((d, i) => d.day.end - (starts[i] ?? d.day.start)));
  const x = scaleLinear().domain([0, longest]).range([labelW, w]);
  /** x of an instant on row `d`: time since that row's 08:00. */
  const xAt = (d: number, t: number) => x(t - (starts[d] ?? 0));
  // Ticks and the bedtime line come from a 24-hour row when there is one.
  const refIndex = Math.max(
    0,
    days.findIndex((d) => d.day.end - d.day.start === 86_400_000),
  );
  const ref0 = days[refIndex];
  const ticks = ref0
    ? hourTicks(ref0.day, starts[refIndex] ?? ref0.day.start, ref0.day.end, w < 520 ? 8 : 4)
    : [];
  if (ref0 && starts[refIndex] !== undefined && !ticks.includes(starts[refIndex]))
    ticks.unshift(starts[refIndex]);
  const bedtime = ref0 ? localInstant(ref0.day, bedtimeMinute) : undefined;
  const top = callout ? 30 : 0;
  const h = top + days.length * (rowH + gap) + 16;
  const visible = days.map((d, i) =>
    d.spans.filter((s) => s.end > (starts[i] ?? 0) && s.end > s.start),
  );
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
      const mid = xAt(d, (here.start + here.end) / 2);
      const dist = (s: DaySpan) => Math.abs(xAt(nd, (s.start + s.end) / 2) - mid);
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
  const tipDay = active ? days[active[0]] : undefined;
  const firstFocusable = visible.findIndex((r) => r.length > 0);
  const end = ref0?.day.end;
  return (
    <figure className="weekstrips" ref={ref}>
      {w > 0 && (
        <svg
          ref={svg}
          width={w}
          height={h}
          {...(interactive
            ? {
                role: 'group',
                'aria-label':
                  'Each day of the week from 08:00 to 04:00, coloured by mode. Use the arrow keys to move between stretches.',
              }
            : { 'aria-hidden': true })}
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
            {ticks.map((t) => (
              <line
                key={t}
                className="weekstrips-tick"
                x1={xAt(refIndex, t)}
                x2={xAt(refIndex, t)}
                y1={0}
                y2={h - 16 - top}
              />
            ))}
            {bedtime !== undefined && (
              <line
                className="weekstrips-bedtime"
                x1={xAt(refIndex, bedtime)}
                x2={xAt(refIndex, bedtime)}
                y1={-2}
                y2={h - 16 - top}
              />
            )}
            {visible.map((spans, d) => {
              const row = days[d];
              const rowEnd = row ? xAt(d, row.day.end) : w;
              return (
                <g
                  key={d}
                  transform={`translate(0,${d * (rowH + gap)})`}
                  className={d === highlight ? 'is-highlight' : undefined}
                  {...(interactive &&
                    spans.length > 0 && { role: 'list', 'aria-label': WEEKDAYS[d] })}
                >
                  <text
                    className="weekstrips-day"
                    x={0}
                    y={rowH / 2}
                    dy="0.35em"
                    aria-hidden="true"
                  >
                    {WEEKDAYS[d]}
                  </text>
                  <rect
                    x={labelW}
                    y={0}
                    width={Math.max(0, rowEnd - labelW)}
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
                    const x0 = xAt(d, Math.max(starts[d] ?? 0, s.start));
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
                        width={Math.max(1.5, xAt(d, s.end) - x0 - 1)}
                        height={rowH}
                        {...(interactive && {
                          role: 'listitem',
                          'aria-label': spanText(s, row?.day.timeZone ?? 'UTC', WEEKDAYS[d]),
                          'aria-describedby': describedBy(hovered && isActive && tipId),
                          tabIndex: focusable ? 0 : -1,
                          onFocus: () => {
                            setActive([d, i]);
                          },
                          onBlur: () => {
                            setActive(null);
                          },
                          onPointerEnter: () => {
                            setActive([d, i]);
                            setHovered(true);
                          },
                          onPointerLeave: () => {
                            setActive(null);
                            setHovered(false);
                          },
                          onKeyDown: (e: KeyboardEvent<SVGRectElement>) => {
                            onKey(e, d, i);
                          },
                        })}
                      />
                    );
                  })}
                </g>
              );
            })}
            {callout && (
              <g className="weekstrips-callout" aria-hidden="true">
                <rect
                  x={xAt(callout.day, callout.span.start) - 3}
                  y={callout.day * (rowH + gap) - 3}
                  width={
                    xAt(callout.day, callout.span.end) - xAt(callout.day, callout.span.start) + 5
                  }
                  height={rowH + 6}
                  rx={6}
                />
                <line
                  x1={xAt(callout.day, callout.span.start) + 1}
                  x2={xAt(callout.day, callout.span.start) + 1}
                  y1={callout.day * (rowH + gap) - 3}
                  y2={-14}
                />
                <text x={xAt(callout.day, callout.span.start) + 1} y={-20}>
                  {callout.text}
                </text>
              </g>
            )}
          </g>
          {ref0 && (
            <g className="axis" transform={`translate(0,${h - 2})`}>
              {ticks.map((t) => (
                <text key={t} x={xAt(refIndex, t)} textAnchor={t === end ? 'end' : 'middle'}>
                  {clockAt(t, ref0.day.timeZone)}
                </text>
              ))}
            </g>
          )}
        </svg>
      )}
      {tip && active && tipDay && (
        <Tip
          id={tipId}
          x={xAt(active[0], (Math.max(starts[active[0]] ?? 0, tip.start) + tip.end) / 2)}
          width={w}
        >
          {spanText(tip, tipDay.day.timeZone, WEEKDAYS[active[0]])}
        </Tip>
      )}
      {!interactive && (
        <ul className="visually-hidden" aria-label="Each day of the week by mode">
          {days.map((d, i) => (
            <li key={i}>
              {i < notInstalled
                ? `${WEEKDAYS[i] ?? ''}: not installed yet`
                : daySummary(WEEKDAYS[i] ?? '', d.spans)}
            </li>
          ))}
        </ul>
      )}
    </figure>
  );
}
