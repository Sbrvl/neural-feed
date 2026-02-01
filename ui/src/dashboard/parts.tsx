import type { ReactNode } from 'react';
import { INTENTION_LABELS } from './labels';
import { Icon } from '../icons';
import { duration } from '../format';
import { MODE_INFO, MODES, modeColor, spanMs, type DaySpan } from '../modes';
import { clockAt } from '../charts/daytime';
import { SiteMark } from '../marks/SiteMark';
import { CategoryGlyph, GLYPH_FOR } from '../marks/glyphs';
import { IconButton, LinkButton } from '../primitives/Button';
import { COVERAGE_LABEL, FIRST_WEEK_ARC, type Coverage } from './copy';
import { useHost } from './host';
import { isFocusBlock } from './model';
import { href } from './router';
import { isFeedDomain } from './spans';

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
  /** A short status beside the title, such as how old a copy is. */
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

/** What a figure covers: "in Chrome" from the extension, "whole Mac" from the app. */
export function CoverageTag({ coverage }: { coverage: Coverage }) {
  return <span className="metric-tag metric-tag-scope">{COVERAGE_LABEL[coverage]}</span>;
}

/** Week stepper and Share. `prev` and `next` are routes; a missing one is a disabled arrow. */
export function WeekActions({
  prev,
  next,
  share = true,
}: {
  prev?: string;
  next?: string;
  share?: boolean;
}) {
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
        {step(prev, 'chevronLeft', 'Previous week')}
        {step(next, 'chevronRight', 'Next week')}
      </div>
      {share && (
        <LinkButton href={href('/share')} icon="share">
          Share
        </LinkButton>
      )}
    </>
  );
}

export function SectionHead({
  id,
  title,
  sub,
  action,
}: {
  id: string;
  title: string;
  sub?: string;
  action?: ReactNode;
}) {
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

export function MoreLink({
  to,
  children,
  label,
}: {
  to: string;
  children: ReactNode;
  label?: string;
}) {
  return (
    <a className="more-link" href={href(to)} aria-label={label}>
      {children}
      <Icon name="arrowRight" size={14} />
    </a>
  );
}

export function Crumbs({ parent, to, current }: { parent: string; to: string; current: string }) {
  return (
    <nav className="crumbs" aria-label="Breadcrumb">
      <a href={href(to)}>{parent}</a>
      <Icon name="chevronRight" size={14} />
      <span aria-current="page">{current}</span>
    </nav>
  );
}

export function ModeLegend() {
  return (
    <ul className="mode-key" aria-label="Modes">
      {MODES.map((m) => (
        <li key={m}>
          <span className="swatch" style={{ background: modeColor(m) }} />
          {MODE_INFO[m].name}
        </li>
      ))}
    </ul>
  );
}

const GLYPH_PX = { 20: 12, 24: 14, 32: 20 } as const;

/**
 * A site, an app by its own icon where the host draws one, or an app by its category: apps
 * have no dot in their category name.
 */
export function PlaceMark({
  site,
  category,
  bundleId,
  size = 24,
}: {
  site: string;
  category?: DaySpan['category'];
  bundleId?: string;
  size?: 20 | 24 | 32;
}) {
  const { appIcon } = useHost();
  if (bundleId !== undefined && appIcon) return appIcon(bundleId, size);
  return site.includes('.') ? (
    <SiteMark domain={site} category={category} size={size} />
  ) : (
    <span className={`logo logo-${size} logo-neutral`} aria-hidden="true">
      <CategoryGlyph glyph={GLYPH_FOR[category ?? 'other']} size={GLYPH_PX[size]} />
    </span>
  );
}

export function SpanRow({
  span,
  timeZone,
  hideFocusTag = false,
}: {
  span: DaySpan & { intention?: keyof typeof INTENTION_LABELS };
  timeZone: string;
  hideFocusTag?: boolean;
}) {
  const ms = spanMs(span);
  return (
    <li className="span-row">
      <PlaceMark site={span.site} category={span.category} />
      <span className="span-line1">
        <span className="span-site">{span.site}</span>
        <span className="span-len num">{duration(ms)}</span>
      </span>
      <span className="span-line2">
        <span className="span-mode">
          <span className="swatch" style={{ background: modeColor(span.mode) }} />
          {MODE_INFO[span.mode].name}
        </span>
        <span className="span-time clock">
          {clockAt(span.start, timeZone)}–{clockAt(span.end, timeZone)}
        </span>
        {isFeedDomain(span.site) && span.mode === 'scroll' && !span.intention && (
          <span className="span-tag">Feed</span>
        )}
        {isFocusBlock(span) && !hideFocusTag && (
          <span className="span-tag span-tag-focus">Focus block</span>
        )}
        {span.intention && (
          <span className="span-intent">
            Came to {INTENTION_LABELS[span.intention].toLowerCase()} · stayed {duration(ms)}
          </span>
        )}
      </span>
    </li>
  );
}

/**
 * Week one sets expectations instead of streaks: what arrives on which day. Nothing to keep up,
 * nothing lost by missing a day.
 */
export function FirstWeekArc({ day }: { day: number }) {
  return (
    <section className="arc" aria-labelledby="arc-title">
      <div className="arc-head">
        <h2 id="arc-title" className="arc-title">
          Your first week
        </h2>
        <p className="arc-sub">Each day adds one thing. There is nothing to keep up.</p>
      </div>
      <ol className="arc-steps">
        {FIRST_WEEK_ARC.map((s) => {
          const st = s.day < day ? 'done' : s.day === day ? 'now' : 'next';
          return (
            <li
              key={s.day}
              className={`arc-step is-${st}`}
              aria-current={st === 'now' ? 'step' : undefined}
            >
              <span className="arc-dot" aria-hidden="true">
                {st === 'done' && <Icon name="check" size={12} />}
              </span>
              <span className="arc-day">Day {s.day}</span>
              <span className="arc-step-title">{s.title}</span>
              <span className="arc-step-body">{s.body}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
