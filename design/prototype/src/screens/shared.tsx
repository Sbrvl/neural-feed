import type { ReactNode } from 'react';
import { href } from '../router';
import { Icon } from '../icons';
import { Figure, DeltaTag, Definition, IconButton, LinkButton } from '../ui';
import { DayColumns } from '../charts';
import type { Delta } from '../format';
import { SCOPE_LABEL } from '../data';
import { useScopeData } from '../scope';

/** One-sentence definitions, shown one tap away from every number (D31). */
export const DEFINITIONS = {
  active: 'Share of time on screen spent creating, deep reading or learning.',
  focus: 'Stretches of 25 minutes or more creating, deep reading or learning, with gaps under 60 seconds.',
  switches: 'Changes between modes that last at least 30 seconds, per hour on screen.',
  chosen: 'Share of feed time spent on posts you didn’t follow or search for (suggested or sponsored).',
  bedtime: 'Feed time after the bedtime you set (23:00).',
  feedTime: 'Minutes a feed was on screen while you were active.',
  quickSkips: 'Share of feed posts you moved past within 3 seconds.',
  longest: 'Your longest continuous time in one feed.',
  onScreen: 'Time a page was visible and you were active, from mouse, keys or a playing video.',
};

/** What a figure covers: "in Chrome" from the extension, "whole Mac" from the app or once the app is connected. */
export function ScopeTag() {
  const { scope } = useScopeData();
  return <span className="metric-tag metric-tag-scope">{SCOPE_LABEL[scope]}</span>;
}

export function PageHeader({
  eyebrow,
  title,
  sub,
  actions,
  badge,
}: {
  eyebrow?: ReactNode;
  title: string;
  sub?: ReactNode;
  actions?: ReactNode;
  /** A short status beside the title, such as how old a cached copy is. */
  badge?: string;
}) {
  return (
    <header className="page-head">
      <div className="page-head-text">
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1 className="page-title">
          {title}
          {badge && <span className="page-badge">{badge}</span>}
        </h1>
        {sub && <p className="page-sub">{sub}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  );
}

/** Week stepper and Share. `prev` and `next` are routes; a missing one is a disabled arrow. */
export function WeekActions({ first, prev, next }: { first?: boolean; prev?: string; next?: string }) {
  const step = (to: string | undefined, icon: 'chevronLeft' | 'chevronRight', label: string) =>
    to ? (
      <a className="icon-btn" href={href(to)} aria-label={label} title={label}>
        <Icon name={icon} />
      </a>
    ) : (
      <IconButton icon={icon} label={label} disabled />
    );
  return (
    <>
      <div className="stepper" role="group" aria-label="Choose week">
        {step(first ? undefined : prev, 'chevronLeft', 'Previous week')}
        {step(next, 'chevronRight', 'Next week')}
      </div>
      {!first && (
        <LinkButton href={href('/share')} icon="share">
          Share
        </LinkButton>
      )}
    </>
  );
}

export function SectionHead({ id, title, sub, action }: { id: string; title: string; sub?: string; action?: ReactNode }) {
  return (
    <div className="section-head">
      <div>
        <h2 id={id} className="section-title">
          {title}
        </h2>
        {sub && <p className="section-sub">{sub}</p>}
      </div>
      {action}
    </div>
  );
}

export function MoreLink({ to, children, label }: { to: string; children: ReactNode; label?: string }) {
  return (
    <a className="more-link" href={href(to)} aria-label={label}>
      {children}
      <Icon name="arrowRight" size={14} />
    </a>
  );
}

export function Tile({
  label,
  def,
  value,
  valueLabel,
  delta,
  days,
  format,
  note,
  highlight,
  tag,
  to,
  context,
}: {
  label: string;
  def: string;
  value: string;
  valueLabel?: string;
  delta?: Delta | null;
  days?: number[];
  format?: (v: number) => string;
  note?: ReactNode;
  highlight?: number;
  tag?: string;
  /** Where the tile's drill-down lives; the label becomes a link to it. */
  to?: string;
  /** What the delta compares with, when it is not the week before. */
  context?: string;
}) {
  return (
    <div className="tile">
      <p className="metric-label">
        {to ? (
          <a className="tile-link" href={href(to)}>
            {label}
          </a>
        ) : (
          <span>{label.slice(0, label.lastIndexOf(' ') + 1)}</span>
        )}
        {/* The last word and the info icon never part, so the icon cannot sit alone on a line. */}
        <span className="nowrap">
          {!to && label.slice(label.lastIndexOf(' ') + 1)}
          <Definition term={label}>{def}</Definition>
        </span>
        {tag && <span className="metric-tag">{tag}</span>}
      </p>
      <Figure value={value} label={valueLabel} />
      {delta !== undefined && <DeltaTag delta={delta} context={context} />}
      {days && format && <DayColumns values={days} format={format} highlight={highlight} />}
      {note && <p className="tile-note">{note}</p>}
    </div>
  );
}
