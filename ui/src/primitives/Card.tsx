import type { HTMLAttributes, ReactNode } from 'react';
import type { Delta } from '../format';
import { DayColumns } from '../charts/DayColumns';
import { Definition } from './Definition';
import { DeltaTag, Figure } from './Figure';

/** A flat card with a hairline (a "panel" in the design). */
export function Card({
  title,
  variant,
  className,
  children,
  ...rest
}: {
  title?: ReactNode;
  variant?: 'flush' | 'quiet' | 'list';
} & HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={`panel${variant ? ` panel-${variant}` : ''}${className ? ' ' + className : ''}`}
      {...rest}
    >
      {title && <h2 className="panel-title">{title}</h2>}
      {children}
    </div>
  );
}

/** A headline number: label with its definition, the figure, the change, an optional week of columns. */
export function Tile({
  label,
  definition,
  value,
  valueLabel,
  delta,
  days,
  format,
  highlight,
  note,
  tag,
  href,
}: {
  label: string;
  definition: string;
  value: string;
  /** The spoken figure, such as "6 hours 52 minutes". */
  valueLabel?: string;
  /** `null` is the first week; leave it out for no comparison line at all. */
  delta?: Delta | null;
  /** Seven daily values, Monday first, drawn as columns under the figure. */
  days?: readonly (number | null)[];
  format?: (value: number) => string;
  highlight?: number;
  note?: ReactNode;
  /** Where the figure comes from, such as "Feeds". */
  tag?: string;
  /** The drill-down; the label becomes a link to it. */
  href?: string;
}) {
  const cut = label.lastIndexOf(' ') + 1;
  return (
    <div className="tile">
      <p className="metric-label">
        {href ? (
          <a className="tile-link" href={href}>
            {label}
          </a>
        ) : (
          <span>{label.slice(0, cut)}</span>
        )}
        {/* The last word and the info icon never part, so the icon cannot sit alone on a line. */}
        <span className="nowrap">
          {!href && label.slice(cut)}
          <Definition term={label}>{definition}</Definition>
        </span>
        {tag && <span className="metric-tag">{tag}</span>}
      </p>
      <Figure value={value} label={valueLabel} />
      {delta !== undefined && <DeltaTag delta={delta} />}
      {days && format && <DayColumns values={days} format={format} highlight={highlight} />}
      {note && <p className="tile-note">{note}</p>}
    </div>
  );
}

/** A tile whose figure hasn't arrived yet in the first week: it says when, never a blank. */
export function LockedTile({ label, day, note }: { label: string; day: number; note: string }) {
  return (
    <div className="tile tile-locked">
      <p className="metric-label">{label}</p>
      <p className="tile-locked-value">Day {day}</p>
      <p className="tile-note">{note}</p>
    </div>
  );
}
