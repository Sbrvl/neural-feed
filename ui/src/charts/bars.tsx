import type { ReactNode } from 'react';
import { PLATFORM_LABELS } from '@neuralfeed/core/labels';
import type { Platform } from '@neuralfeed/core/domain';
import { duration, share } from '../format';
import { isActiveMode, MODE_INFO, MODES, modeColor, type Mode } from '../modes';
import { grow } from './useWidth';

/*
 * Part-of-whole bars and ranked lists (docs/design/system.md, "Data visualisation"): one stacked
 * bar, never a pie; labels on the data; a ranked list is ink whatever it ranks.
 */

/** Time by mode as one stacked bar, active modes first and bracketed. Values in ms. */
export function ModeBar({
  msByMode,
  size = 'lg',
  legend = true,
}: {
  msByMode: Readonly<Record<Mode, number>>;
  size?: 'sm' | 'lg';
  legend?: boolean;
}) {
  const total = MODES.reduce((a, m) => a + msByMode[m], 0) || 1;
  const activeShare = MODES.filter(isActiveMode).reduce((a, m) => a + msByMode[m], 0) / total;
  return (
    <figure className={`modebar modebar-${size}`}>
      {legend && (
        <div className="modebar-groups" aria-hidden="true">
          <span className="modebar-group" style={{ width: `${activeShare * 100}%` }}>
            Active {share(activeShare)}
          </span>
          <span className="modebar-group modebar-group-rest">
            Everything else {share(1 - activeShare)}
          </span>
        </div>
      )}
      <div
        className="modebar-track"
        role="img"
        aria-label={
          'Time by mode: ' +
          MODES.map((m) => `${MODE_INFO[m].name} ${share(msByMode[m] / total)}`).join(', ')
        }
      >
        {/* A mode with no time draws nothing: an empty segment would still leave a gap sliver. */}
        {MODES.map((m, i) =>
          msByMode[m] > 0 ? (
            <span
              key={m}
              className={`modebar-seg${i === 2 ? ' is-group-end' : ''}`}
              style={{ ...grow(i), flexGrow: msByMode[m], background: modeColor(m) }}
            />
          ) : null,
        )}
      </div>
      {legend && (
        <figcaption className="mode-legend" aria-hidden="true">
          {MODES.filter((m) => msByMode[m] > 0).map((m) => (
            <span key={m} className="mode-legend-item">
              <span className="swatch" style={{ background: modeColor(m) }} />
              <span className="mode-legend-name">{MODE_INFO[m].name}</span>
              <span className="mode-legend-value">{share(msByMode[m] / total)}</span>
              <span className="mode-legend-min">{duration(msByMode[m])}</span>
            </span>
          ))}
        </figcaption>
      )}
    </figure>
  );
}

/**
 * Chosen for you against you chose: ink for suggested, hatch for sponsored, paper for followed
 * or searched. Reads in greyscale. Shares are of the labelled time; `unknown` is the unlabelled share.
 */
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
  const label = `${share(chosen)} chosen for you${sponsored ? `, including ${share(sponsored)} sponsored` : ''}; ${share(self)} you chose`;
  return (
    <figure className={`sharebar sharebar-${size}`}>
      <div className="sharebar-track" role="img" aria-label={label}>
        <span className="sharebar-seg seg-ink" style={{ ...grow(0), flexGrow: suggested }} />
        {sponsored > 0 && (
          <span className="sharebar-seg seg-hatch" style={{ ...grow(1), flexGrow: sponsored }} />
        )}
        <span className="sharebar-seg seg-paper" style={{ ...grow(2), flexGrow: self }} />
      </div>
      {showLegend && (
        <figcaption className="sharebar-legend">
          <span className="legend-item">
            <span className="swatch swatch-ink" />
            Suggested <span className="legend-value">{share(suggested)}</span>
          </span>
          {sponsored > 0 && (
            <span className="legend-item">
              <span className="swatch swatch-hatch" />
              Sponsored <span className="legend-value">{share(sponsored)}</span>
            </span>
          )}
          <span className="legend-item">
            <span className="swatch swatch-paper" />
            Followed or searched <span className="legend-value">{share(self)}</span>
          </span>
          {unknown > 0 && (
            <span className="legend-note">Of the {share(1 - unknown)} we could label</span>
          )}
        </figcaption>
      )}
    </figure>
  );
}

export interface Segment {
  key: string;
  label: string;
  share: number;
  color: string;
}

/** A categorical part-of-whole bar with a direct legend, such as topics. */
export function StackedBar({ segments, label }: { segments: readonly Segment[]; label: string }) {
  return (
    <figure className="stacked">
      <div
        className="stacked-track"
        role="img"
        aria-label={label + ': ' + segments.map((s) => `${s.label} ${share(s.share)}`).join(', ')}
      >
        {segments.map((s, i) => (
          <span
            key={s.key}
            className="stacked-seg"
            style={{ ...grow(i), flexGrow: s.share, background: s.color }}
          />
        ))}
      </div>
      <figcaption className="mode-legend" aria-hidden="true">
        {segments.map((s) => (
          <span key={s.key} className="mode-legend-item">
            <span className="swatch" style={{ background: s.color }} />
            <span className="mode-legend-name">{s.label}</span>
            <span className="mode-legend-value">{share(s.share)}</span>
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

export interface BarRow {
  key: string;
  label: ReactNode;
  value: number;
  previous?: number;
}

/**
 * Ranked horizontal bars as a table, ink on track; last week is a thin tick on each bar, and
 * `delta` adds the change as its own column.
 */
export function BarList({
  rows,
  max,
  format = share,
  label,
  compare = 'Last week',
  delta,
}: {
  rows: readonly BarRow[];
  max?: number;
  format?: (value: number) => string;
  label: string;
  compare?: string;
  delta?: (now: number, before: number) => string;
}) {
  const top =
    max ?? Math.max(Number.EPSILON, ...rows.map((r) => Math.max(r.value, r.previous ?? 0)));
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
                <span
                  className="barlist-bar"
                  style={{ ...grow(i), width: `${(r.value / top) * 100}%` }}
                />
                {r.previous !== undefined && (
                  <span
                    className="barlist-prev"
                    style={{ left: `${(r.previous / top) * 100}%` }}
                    title={`${compare}: ${format(r.previous)}`}
                  />
                )}
              </span>
            </td>
            <td className="barlist-value">{format(r.value)}</td>
            {delta && (
              <td className="barlist-delta">
                {r.previous !== undefined ? delta(r.value, r.previous) : ''}
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Per-platform feed time as one row, with names: colour is never alone. Values in ms. */
export function PlatformRow({ items }: { items: readonly (readonly [Platform, number])[] }) {
  const total = items.reduce((a, [, ms]) => a + ms, 0) || 1;
  const min = (ms: number) => Math.round(ms / 60_000);
  return (
    <figure className="platrow">
      <div
        className="platrow-track"
        role="img"
        aria-label={items.map(([id, ms]) => `${PLATFORM_LABELS[id]} ${min(ms)} minutes`).join(', ')}
      >
        {items.map(([id, ms], i) => (
          <span
            key={id}
            className="platrow-seg"
            style={{ ...grow(i), flexGrow: ms / total, background: `var(--platform-${id})` }}
          />
        ))}
      </div>
      <figcaption className="platrow-legend" aria-hidden="true">
        {items.map(([id, ms]) => (
          <span key={id} className="platrow-item">
            <span className="swatch" style={{ background: `var(--platform-${id})` }} />
            {PLATFORM_LABELS[id]}
            <span className="platrow-min">{min(ms)}</span>
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

/** ms for durations, 0 to 1 for shares, whole numbers for counts. */
export type GoalUnit = 'ms' | 'share' | 'count';

export interface GoalReading {
  current: number;
  target: number;
  unit: GoalUnit;
}

/**
 * Goal progress: a 4px ink fill with the goal as a tick that turns ink when met. `warn` is a
 * limit's earlier step, where a nudge comes before the block, drawn as a shorter tick.
 */
export function GoalMeter({
  current,
  target,
  unit,
  direction = 'under',
  warn,
}: GoalReading & { direction?: 'under' | 'over'; warn?: number }) {
  const scaleMax = unit === 'share' ? 1 : Math.max(target, current) * 1.15 || 1;
  const met = direction === 'over' ? current >= target : current <= target;
  return (
    <span className={`meter meter-${direction}${met ? ' is-met' : ''}`} aria-hidden="true">
      <span className="meter-track" />
      <span
        className="meter-fill"
        style={{ width: `${Math.min(100, (current / scaleMax) * 100)}%` }}
      />
      {warn !== undefined && (
        <span className="meter-warn" style={{ left: `${(warn / scaleMax) * 100}%` }} />
      )}
      <span className="meter-target" style={{ left: `${(target / scaleMax) * 100}%` }} />
    </span>
  );
}

/** "47% · goal 40%", "1 h 33 min · goal 1 h". Never a fraction. */
export function goalLabel({ current, target, unit }: GoalReading): string {
  const f = (v: number) => (unit === 'share' ? share(v) : unit === 'ms' ? duration(v) : String(v));
  return `${f(current)} · goal ${f(target)}`;
}
