import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { scaleBand, scaleLinear } from 'd3-scale';
import { arc, line, curveLinear } from 'd3-shape';
import { DAYS, MODES, hourLabel, modeColor, modeLabel, type Mode, type PlatformId, type Span } from './data';
import { minutes, percent, type Delta } from './format';
import { DeltaTag } from './ui';

/*
 * Charts: hand-built SVG on d3-scale and d3-shape. Rules (docs/design/system.md, "Data visualisation"):
 * bars over pies, labels on the data, hairline axes, no gridlines unless they carry a value,
 * no colour meaning good or bad, and every chart has a text equivalent.
 */

const grow = (i: number): CSSProperties => ({ '--i': i } as CSSProperties);

/** Width of an element, kept current. Charts draw at real pixels so text never stretches. */
function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.getBoundingClientRect().width);
    const ro = new ResizeObserver(([e]) => e && setW(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

const DAY_MINUTES = 1440;
const clock = (m: number) => hourLabel(Math.floor(m / 60)).slice(0, 2) + ':' + String(Math.round(m % 60)).padStart(2, '0');

/* ---------- Day strip: one day from 04:00 to 04:00, one colour per mode ---------- */

export interface Range {
  from: number;
  to: number;
}

const spanText = (s: Span, day?: string) =>
  `${day ? day + ' · ' : ''}${modeLabel(s.mode)} · ${s.site} · ${clock(s.start)}–${clock(s.end)} · ${minutes(s.end - s.start)}`;

/** Arrow keys move between spans; Home and End jump to the ends. Returns the next index or null. */
function stepIndex(key: string, i: number, n: number): number | null {
  if (key === 'ArrowRight') return Math.min(n - 1, i + 1);
  if (key === 'ArrowLeft') return Math.max(0, i - 1);
  if (key === 'Home') return 0;
  if (key === 'End') return n - 1;
  return null;
}

function Tip({ x, w, children }: { x: number; w: number; children: ReactNode }) {
  // Kept inside the figure: anchored left, centre or right depending on where the span sits.
  const align = x < 120 ? 'start' : x > w - 120 ? 'end' : 'middle';
  return (
    <span className={`chart-tip chart-tip-${align}`} style={{ left: x }} role="status">
      {children}
    </span>
  );
}

export function DayStrip({
  spans,
  now,
  height = 40,
  axis = true,
  bedtime = 1140,
  label,
  from = 240,
  // One scale on every screen: a day in progress ends an hour past now, or half an hour past bedtime so
  // the bedtime line is always on it, whichever is later. A finished day runs to 04:00.
  to = now !== undefined ? Math.min(DAY_MINUTES, Math.max(now + 60, bedtime + 30)) : DAY_MINUTES,
  ghost,
  range,
  onRange,
}: {
  spans: Span[];
  /** Minutes after 04:00; later time is drawn as not yet happened. */
  now?: number;
  height?: number;
  axis?: boolean;
  bedtime?: number;
  label: string;
  /** Visible window in minutes after 04:00 (default 08:00 to 04:00, or to the crop above for a day in progress). */
  from?: number;
  to?: number;
  /** A typical day, drawn at 25% behind this one. */
  ghost?: Span[];
  /** A selected range, and a way to change it by dragging or with Shift and the arrow keys. */
  range?: Range | null;
  onRange?: (r: Range | null) => void;
}) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const [anchor, setAnchor] = useState<number | null>(null);
  const drag = useRef<number | null>(null);
  const x = scaleLinear().domain([from, to]).range([0, w]);
  const step = w < 420 ? 480 : 240;
  const ticks = [from];
  for (let m = Math.ceil((from + 1) / step) * step; m < to; m += step) ticks.push(m);
  if (to % 60 === 0) ticks.push(to); // a cropped strip ends at now + 1 h; the now label marks it instead
  const shown = spans.filter((s) => s.end > from);
  const minuteAt = (clientX: number) => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return from;
    const m = x.invert(clientX - box.left);
    return Math.round(Math.max(from, Math.min(now ?? to, m)) / 5) * 5;
  };
  const onKey = (e: React.KeyboardEvent, i: number) => {
    if (e.key === 'Escape' && range) {
      onRange?.(null);
      setAnchor(null);
      return;
    }
    const next = stepIndex(e.key, i, shown.length);
    if (next === null) return;
    e.preventDefault();
    setActive(next);
    (e.currentTarget.parentNode?.children[next] as SVGElement | undefined)?.focus();
    if (e.shiftKey && onRange) {
      const a = anchor ?? i;
      setAnchor(a);
      const lo = shown[Math.min(a, next)]!;
      const hi = shown[Math.max(a, next)]!;
      onRange({ from: lo.start, to: hi.end });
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
            (e.target as Element).setPointerCapture?.(e.pointerId);
            drag.current = minuteAt(e.clientX);
          }}
          onPointerMove={(e) => {
            if (drag.current === null || !onRange) return;
            const m = minuteAt(e.clientX);
            if (Math.abs(m - drag.current) >= 10) onRange({ from: Math.min(drag.current, m), to: Math.max(drag.current, m) });
          }}
          onPointerUp={() => {
            drag.current = null;
          }}
        >
          <rect x={0} y={0} width={w} height={height} rx={6} className="daystrip-track" />
          {ghost?.filter((s) => s.end > from && s.start < to).map((s, i) => (
            <rect key={'g' + i} className="daystrip-ghost" x={x(Math.max(from, s.start))} y={0} width={Math.max(1.5, x(Math.min(to, s.end)) - x(Math.max(from, s.start)) - 1)} height={height} />
          ))}
          {now !== undefined && now < to && <rect x={x(now)} y={0} width={w - x(now)} height={height} className="daystrip-future" />}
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
                  onFocus={() => setActive(i)}
                  onBlur={() => setActive(null)}
                  onPointerEnter={() => setActive(i)}
                  onPointerLeave={() => setActive(null)}
                  onKeyDown={(e) => onKey(e, i)}
                />
              );
            })}
          </g>
          {range && (
            <g className="daystrip-range" aria-hidden="true">
              <rect x={0} y={0} width={x(range.from)} height={height} className="daystrip-dim" />
              <rect x={x(range.to)} y={0} width={Math.max(0, w - x(range.to))} height={height} className="daystrip-dim" />
              <rect x={x(range.from) + 0.5} y={0.5} width={Math.max(0, x(range.to) - x(range.from) - 1)} height={height - 1} rx={4} className="daystrip-range-box" />
            </g>
          )}
          {bedtime > from && bedtime < to && (
            <g className="daystrip-bedtime" transform={`translate(${Math.round(x(bedtime)) + 0.5},0)`}>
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
                  <text key={m} x={x(m)} textAnchor={m === from ? 'start' : m === to ? 'end' : 'middle'}>
                    {hourLabel(m / 60)}
                  </text>
                ))}
            </g>
          )}
        </svg>
      )}
      {tip && <Tip x={x((Math.max(from, tip.start) + tip.end) / 2)} w={w}>{spanText(tip)}</Tip>}
    </figure>
  );
}

/* ---------- Seven days stacked, one shared axis ---------- */

export interface Callout {
  day: number;
  span: Span;
  text: string;
}

export function WeekStrips({
  days,
  highlight,
  from = 240,
  rowH = 22,
  gap = 10,
  callout,
  interactive = true,
  notInstalled = 0,
}: {
  days: Span[][];
  highlight?: number;
  /** Leading days before the extension was installed: hatched and labelled, so they don't read as empty days. */
  notInstalled?: number;
  from?: number;
  rowH?: number;
  gap?: number;
  /** One span outlined and labelled, such as the longest focus block. */
  callout?: Callout;
  interactive?: boolean;
}) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<[number, number] | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const labelW = 40;
  const x = scaleLinear().domain([from, DAY_MINUTES]).range([labelW, w]);
  const step = w < 520 ? 480 : 240;
  const ticks = [];
  // From the first hour shown, so 08:00 keeps its tick on a phone too.
  for (let m = from; m <= DAY_MINUTES; m += step) ticks.push(m);
  const top = callout ? 30 : 0;
  const h = top + days.length * (rowH + gap) + 16;
  const visible = days.map((spans) => spans.filter((s) => s.end > from));
  const focusAt = (d: number, i: number) => {
    setActive([d, i]);
    svg.current?.querySelector<SVGElement>(`[data-span="${d}-${i}"]`)?.focus();
  };
  const onKey = (e: React.KeyboardEvent, d: number, i: number) => {
    const row = visible[d]!;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const nd = e.key === 'ArrowUp' ? d - 1 : d + 1;
      const target = visible[nd];
      if (!target?.length) return;
      // Same time of day on the next row: the span nearest the middle of this one.
      const mid = (row[i]!.start + row[i]!.end) / 2;
      let best = 0;
      target.forEach((s, j) => { if (Math.abs((s.start + s.end) / 2 - mid) < Math.abs((target[best]!.start + target[best]!.end) / 2 - mid)) best = j; });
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
  const hatchId = 'hatch' + useId().replace(/:/g, '');
  return (
    <figure className="weekstrips" ref={ref}>
      {w > 0 && (
        <svg ref={svg} width={w} height={h} role="group" aria-label="Each day of the week from 08:00 to 04:00, coloured by mode. Use the arrow keys to move between stretches.">
          {notInstalled > 0 && (
            <defs>
              <pattern id={hatchId} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect width="6" height="6" className="weekstrips-hatch-bg" />
                <line x1="0" y1="0" x2="0" y2="6" className="weekstrips-hatch-line" />
              </pattern>
            </defs>
          )}
          <g transform={`translate(0,${top})`}>
            {ticks.map((m) => (
              <line key={m} className="weekstrips-tick" x1={x(m)} x2={x(m)} y1={0} y2={h - 16 - top} />
            ))}
            <line className="weekstrips-bedtime" x1={x(1140)} x2={x(1140)} y1={-2} y2={h - 16 - top} />
            {visible.map((spans, d) => (
              <g key={d} transform={`translate(0,${d * (rowH + gap)})`} className={d === highlight ? 'is-highlight' : undefined} role="list" aria-label={DAYS[d]}>
                <text className="weekstrips-day" x={0} y={rowH / 2} dy="0.35em" aria-hidden="true">
                  {DAYS[d]}
                </text>
                <rect x={labelW} y={0} width={w - labelW} height={rowH} rx={4} className="daystrip-track" style={d < notInstalled ? { fill: `url(#${hatchId})` } : undefined} />
                {d < notInstalled && (
                  <text className="weekstrips-note" x={labelW + 8} y={rowH / 2} dy="0.35em">
                    Not installed yet
                  </text>
                )}
                {spans.map((s, i) => {
                  const x0 = x(Math.max(from, s.start));
                  const isActive = active?.[0] === d && active[1] === i;
                  return (
                    <rect
                      key={i}
                      data-span={`${d}-${i}`}
                      role={interactive ? 'listitem' : undefined}
                      aria-label={interactive ? spanText(s, DAYS[d]) : undefined}
                      tabIndex={interactive ? ((active ? isActive : d === firstFocusable && i === 0) ? 0 : -1) : undefined}
                      className="daystrip-span"
                      style={{ ...grow(d * 2 + i * 0.25), fill: modeColor(s.mode) }}
                      x={x0}
                      y={0}
                      width={Math.max(1.5, x(s.end) - x0 - 1)}
                      height={rowH}
                      onFocus={interactive ? () => setActive([d, i]) : undefined}
                      onBlur={interactive ? () => setActive(null) : undefined}
                      onPointerEnter={interactive ? () => setActive([d, i]) : undefined}
                      onPointerLeave={interactive ? () => setActive(null) : undefined}
                      onKeyDown={interactive ? (e) => onKey(e, d, i) : undefined}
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
                {/* A key, not a leader line: a line from the label would cross every row above the block. */}
                <rect x={1} y={-31} width={18} height={13} rx={4} />
                <text x={28} y={-20}>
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
      {tip && active && <Tip x={x((Math.max(from, tip.start) + tip.end) / 2)} w={w}>{spanText(tip, DAYS[active[0]])}</Tip>}
    </figure>
  );
}

/* ---------- Living toolbar icon: a ring of today's modes ---------- */

/** The toolbar icon: today's modes as a ring, in order around the clock face from 04:00. */
export function ModeRing({ spans, size = 32, stroke = 4, now }: { spans: Span[]; size?: number; stroke?: number; now?: number }) {
  const r = (size - stroke) / 2;
  const c = size / 2;
  const arcFor = arc<Span>()
    .innerRadius(r - stroke / 2)
    .outerRadius(r + stroke / 2)
    .startAngle((s) => (s.start / DAY_MINUTES) * Math.PI * 2)
    .endAngle((s) => Math.max((s.start + 4) / DAY_MINUTES, s.end / DAY_MINUTES) * Math.PI * 2)
    .padAngle(0.012);
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="modering" aria-hidden="true">
      <circle cx={c} cy={c} r={r} className="modering-track" strokeWidth={stroke} fill="none" />
      <g transform={`translate(${c},${c})`}>
        {spans.map((s, i) => (
          <path key={i} d={arcFor(s) ?? ''} style={{ fill: modeColor(s.mode) }} />
        ))}
        {now !== undefined && (
          // "Now" is a dot on the ring, where the day has reached; the empty arc ahead is the rest of the day.
          <circle
            className="modering-now"
            cx={Math.sin((now / DAY_MINUTES) * Math.PI * 2) * r}
            cy={-Math.cos((now / DAY_MINUTES) * Math.PI * 2) * r}
            r={Math.max(1.5, stroke * 0.42)}
          />
        )}
      </g>
    </svg>
  );
}

/* ---------- Mode mix: one stacked bar, active modes first, bracketed ---------- */

export function ModeBar({ minutesByMode, size = 'lg', legend = true }: { minutesByMode: Record<Mode, number>; size?: 'sm' | 'lg'; legend?: boolean }) {
  const total = MODES.reduce((a, m) => a + minutesByMode[m.id], 0) || 1;
  const activeShare = MODES.filter((m) => m.active).reduce((a, m) => a + minutesByMode[m.id], 0) / total;
  return (
    <figure className={`modebar modebar-${size}`}>
      {legend && (
        <div className="modebar-groups" aria-hidden="true">
          <span className="modebar-group" style={{ width: `${activeShare * 100}%` }}>
            Active {percent(activeShare)}
          </span>
          <span className="modebar-group modebar-group-rest">Everything else {percent(1 - activeShare)}</span>
        </div>
      )}
      <div
        className="modebar-track"
        role="img"
        aria-label={'Time by mode: ' + MODES.map((m) => `${m.label} ${percent(minutesByMode[m.id] / total)}`).join(', ')}
      >
        {/* A mode with no time draws nothing: an empty segment would still leave a gap sliver. */}
        {MODES.map((m, i) =>
          minutesByMode[m.id] > 0 ? (
            <span
              key={m.id}
              className={`modebar-seg${i === 2 ? ' is-group-end' : ''}`}
              style={{ ...grow(i), flexGrow: minutesByMode[m.id], background: modeColor(m.id) }}
            />
          ) : null,
        )}
      </div>
      {legend && (
        <figcaption className="mode-legend" aria-hidden="true">
          {MODES.filter((m) => minutesByMode[m.id] > 0).map((m) => (
            <span key={m.id} className="mode-legend-item">
              <span className="swatch" style={{ background: modeColor(m.id) }} />
              <span className="mode-legend-name">{m.label}</span>
              <span className="mode-legend-value">{percent(minutesByMode[m.id] / total)}</span>
              <span className="mode-legend-min">{minutes(minutesByMode[m.id])}</span>
            </span>
          ))}
        </figcaption>
      )}
    </figure>
  );
}

/* ---------- Trend: one share over the weeks so far, a line and a quiet area ---------- */

export function Trend({ values, labels, format = percent, height = 56 }: { values: number[]; labels: string[]; format?: (v: number) => string; height?: number }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const pad = 4;
  const top = 16;
  const x = scaleLinear().domain([0, values.length - 1]).range([pad, w - pad]);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  // A line, no fill: the scale is fitted to the values, so both ends carry their figure instead of a zero baseline.
  const y = scaleLinear().domain([lo, hi === lo ? lo + 1 : hi]).range([height - pad, top]);
  const pts = values.map((v, i) => [x(i), y(v)] as [number, number]);
  // Straight segments: eight weekly values, nothing in between to interpolate.
  const d = line().curve(curveLinear)(pts) ?? '';
  const last = pts[pts.length - 1];
  return (
    <figure className="trend" ref={ref}>
      {w > 0 && last && (
        <svg width={w} height={height} role="img" aria-label={labels.map((l, i) => `${l} ${format(values[i] ?? 0)}`).join(', ')}>
          <path d={d} className="trend-line" pathLength={1} />
          {pts.slice(0, -1).map(([px, py], i) => (
            <circle key={i} cx={px} cy={py} r={1.75} className="trend-dot" />
          ))}
          <circle cx={last[0]} cy={last[1]} r={3.5} className="trend-last" />
          <text x={pts[0]![0]} y={pts[0]![1] - 7} className="trend-end" textAnchor="start">
            {format(values[0] ?? 0)}
          </text>
          <text x={last[0]} y={last[1] - 9} className="trend-end trend-end-last" textAnchor="end">
            {format(values[values.length - 1] ?? 0)}
          </text>
        </svg>
      )}
    </figure>
  );
}

/* ---------- Source share: chosen for you vs you chose ---------- */

export function ShareBar({
  chosen,
  sponsored = 0,
  unknown = 0,
  size = 'lg',
  showLegend = true,
}: {
  chosen: number;
  sponsored?: number;
  unknown?: number;
  size?: 'sm' | 'md' | 'lg';
  showLegend?: boolean;
}) {
  const suggested = Math.max(0, chosen - sponsored);
  const self = 1 - chosen;
  const label = `${percent(chosen)} chosen for you${sponsored ? `, including ${percent(sponsored)} sponsored` : ''}; ${percent(self)} you chose`;
  return (
    <figure className={`sharebar sharebar-${size}`}>
      <div className="sharebar-track" role="img" aria-label={label}>
        <span className="sharebar-seg seg-ink" style={{ ...grow(0), flexGrow: suggested }} />
        {sponsored > 0 && <span className="sharebar-seg seg-hatch" style={{ ...grow(1), flexGrow: sponsored }} />}
        <span className="sharebar-seg seg-paper" style={{ ...grow(2), flexGrow: self }} />
      </div>
      {showLegend && (
        <figcaption className="sharebar-legend">
          <span className="legend-item">
            <span className="swatch swatch-ink" />
            Suggested <span className="legend-value">{percent(suggested)}</span>
          </span>
          {sponsored > 0 && (
            <span className="legend-item">
              <span className="swatch swatch-hatch" />
              Sponsored <span className="legend-value">{percent(sponsored)}</span>
            </span>
          )}
          <span className="legend-item">
            <span className="swatch swatch-paper" />
            Followed or searched <span className="legend-value">{percent(self)}</span>
          </span>
          {unknown > 0 && <span className="legend-note">Of the {percent(1 - unknown)} we could label</span>}
        </figcaption>
      )}
    </figure>
  );
}

/* ---------- Categorical stacked bar with direct labels ---------- */

export interface Segment {
  key: string;
  label: string;
  share: number;
  color: string;
}

export function StackedBar({ segments, label }: { segments: Segment[]; label: string }) {
  return (
    <figure className="stacked">
      <div className="stacked-track" role="img" aria-label={label + ': ' + segments.map((s) => `${s.label} ${percent(s.share)}`).join(', ')}>
        {segments.map((s, i) => (
          <span key={s.key} className="stacked-seg" style={{ ...grow(i), flexGrow: s.share, background: s.color }} />
        ))}
      </div>
      <figcaption className="mode-legend" aria-hidden="true">
        {segments.map((s) => (
          <span key={s.key} className="mode-legend-item">
            <span className="swatch" style={{ background: s.color }} />
            <span className="mode-legend-name">{s.label}</span>
            <span className="mode-legend-value">{percent(s.share)}</span>
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

/* ---------- Ranked horizontal bars ---------- */

/*
 * One fill rule across charts: a ranked list is ink, whatever it ranks. Colour names a category only on a
 * swatch beside the label or in a part-of-whole bar, so the same mode never appears in two encodings.
 */
export function BarList({
  rows,
  max,
  format = percent,
  label,
  compare,
  delta,
}: {
  rows: { key: string; label: ReactNode; value: number; previous?: number }[];
  max?: number;
  format?: (v: number) => string;
  label: string;
  compare?: string;
  /** Show the change from previous as its own column: a triangle and the amount, as everywhere else. */
  delta?: (now: number, before: number) => Delta;
}) {
  const top = max ?? Math.max(...rows.map((r) => Math.max(r.value, r.previous ?? 0)));
  return (
    <table className={`barlist${delta ? ' has-delta' : ''}`}>
      <caption className="visually-hidden">{label}</caption>
      <tbody>
        {rows.map((r, i) => (
          <tr key={r.key}>
            <th scope="row" className="barlist-label">
              {r.label}
            </th>
            <td className="barlist-bar-cell">
              <span className="barlist-track">
                <span className="barlist-bar" style={{ ...grow(i), width: `${(r.value / top) * 100}%` }} />
                {r.previous !== undefined && (
                  <span className="barlist-prev" style={{ left: `${(r.previous / top) * 100}%` }} title={`${compare ?? 'Last week'}: ${format(r.previous)}`} />
                )}
              </span>
            </td>
            <td className="barlist-value">{format(r.value)}</td>
            {delta && <td className="barlist-delta">{r.previous !== undefined && <DeltaTag delta={delta(r.value, r.previous)} context="" />}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/* ---------- Hour of day: 24 columns from 04:00, when days roll over ---------- */

export function HourStrip({ minutes: mins, bedtimeIndex, height = 112 }: { minutes: number[]; bedtimeIndex: number; height?: number }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const x = scaleBand<number>().domain(mins.map((_, i) => i)).range([0, w]).paddingInner(0.18);
  const max = Math.max(...mins);
  const y = scaleLinear().domain([0, max]).range([0, height - 18]);
  const peak = mins.indexOf(max);
  const bx = (x(bedtimeIndex) ?? 0) - (x.step() * x.paddingInner()) / 2;
  return (
    <figure className="hours" ref={ref}>
      {w > 0 && (
        <svg width={w} height={height + 22} role="img" aria-label={`Feed time by hour. Most at ${hourLabel(peak)}, ${max} minutes over the week.`}>
          <rect x={bx} y={0} width={w - bx} height={height} className="hours-late" />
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
          {/* A light scale in minutes, so the bars read as amounts, not only as a shape. */}
          {(max >= 90 ? [60, 120, 180] : [15, 30, 45, 60]).filter((t) => y(t) < y(max) - 14).map((t) => (
            <g key={t} className="hours-grid">
              <line x1={0} x2={w} y1={height - y(t) + 0.5} y2={height - y(t) + 0.5} />
              <text x={0} y={height - y(t) - 4}>
                {t} min
              </text>
            </g>
          ))}
          {mins.map((m, i) => {
            const h = m ? Math.max(2, y(m)) : 0;
            return (
              <rect key={i} className="hours-bar" style={grow(i)} x={x(i)} y={height - h} width={x.bandwidth()} height={h} rx={1.5}>
                <title>{`${hourLabel(i)}: ${m} min`}</title>
              </rect>
            );
          })}
          <PeakLabel peak={peak} x={x} height={height} h={y(max)} max={max} />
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

function PeakLabel({ peak, x, height, h, max }: { peak: number; x: ReturnType<typeof scaleBand<number>>; height: number; h: number; max: number }) {
  const cx = (x(peak) ?? 0) + x.bandwidth() / 2;
  return (
    <text x={cx} y={height - h - 6} textAnchor="middle" className="hours-peak">
      {max} min
    </text>
  );
}

/* ---------- Seven day micro columns for number tiles ---------- */

export function DayColumns({ values, format, highlight }: { values: number[]; format: (v: number) => string; highlight?: number }) {
  const max = Math.max(...values, 0.0001);
  return (
    <div className="days">
      <div className="days-plot" role="img" aria-label={values.map((v, i) => `${DAYS[i]} ${format(v)}`).join(', ')}>
        {values.map((v, i) => (
          <span key={i} className={`days-col${i === highlight ? ' is-highlight' : ''}`} title={`${DAYS[i]}: ${format(v)}`}>
            <span className="days-bar" style={{ ...grow(i), height: `${v === 0 ? 0 : Math.max(8, (v / max) * 100)}%` }} />
          </span>
        ))}
      </div>
      <div className="days-labels" aria-hidden="true">
        {DAYS.map((d) => (
          <span key={d}>{d[0]}</span>
        ))}
      </div>
    </div>
  );
}

/* ---------- Per-platform minutes as one row ---------- */

export function PlatformRow({ items, names }: { items: [PlatformId, number][]; names: Record<string, string> }) {
  const total = items.reduce((a, [, m]) => a + m, 0);
  return (
    <figure className="platrow">
      <div className="platrow-track" role="img" aria-label={items.map(([id, m]) => `${names[id]} ${m} minutes`).join(', ')}>
        {items.map(([id, m], i) => (
          <span key={id} className="platrow-seg" style={{ ...grow(i), flexGrow: m / total, background: `var(--platform-${id})` }} />
        ))}
      </div>
      <figcaption className="platrow-legend" aria-hidden="true">
        {items.map(([id, m]) => (
          <span key={id} className="platrow-item">
            <span className="swatch" style={{ background: `var(--platform-${id})` }} />
            {names[id]}
            <span className="platrow-min">{m}</span>
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

/* ---------- Goal progress: a 4px ink track with the goal as a tick ---------- */

/** `warn`: a limit's earlier step, where a nudge comes before the block; drawn as a shorter tick. */
export function GoalMeter({
  current, target, unit, direction = 'under', warn, labels = false,
}: { current: number; target: number; unit: 'min' | '%' | 'blocks'; direction?: 'under' | 'over'; warn?: number; labels?: boolean }) {
  const scaleMax = unit === '%' ? 100 : Math.max(target, current) * 1.15;
  const fill = Math.min(100, (current / scaleMax) * 100);
  const tick = (target / scaleMax) * 100;
  const met = direction === 'over' ? current >= target : current <= target;
  return (
    <span className={`meter meter-${direction}${met ? ' is-met' : ''}${labels ? ' meter-labelled' : ''}`} aria-hidden="true">
      <span className="meter-track" />
      <span className="meter-fill" style={{ width: `${fill}%` }} />
      {warn !== undefined && <span className="meter-warn" style={{ left: `${(warn / scaleMax) * 100}%` }} />}
      <span className="meter-target" style={{ left: `${tick}%` }} />
      {/* Named ticks, above the track: which line is the limit and which the nudge. */}
      {labels && warn !== undefined && (
        <span className="meter-tick-label" style={{ left: `${(warn / scaleMax) * 100}%` }}>
          Nudge
        </span>
      )}
      {labels && (
        <span className="meter-tick-label meter-tick-label-target" style={{ left: `${tick}%` }}>
          Limit
        </span>
      )}
    </span>
  );
}

/** "47% · goal 40%", "93 min · goal 60 min". Never a fraction. */
export function goalLabel(g: { current: number; target: number; unit: 'min' | '%' | 'blocks' }): string {
  const f = (v: number) => (g.unit === '%' ? v + '%' : g.unit === 'min' ? minutes(v) : String(v));
  return `${f(g.current)} · goal ${f(g.target)}`;
}
