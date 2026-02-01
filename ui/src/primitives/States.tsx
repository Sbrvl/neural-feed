import type { ReactNode } from 'react';
import { Icon } from '../icons';

/** Seven empty day columns on a hairline: the shape of a week waiting for data. */
function EmptyArt() {
  return (
    <svg className="empty-art" width="120" height="48" viewBox="0 0 120 48" aria-hidden="true">
      {Array.from({ length: 7 }, (_, i) => {
        const lift = ((i * 7) % 3) * 6;
        return (
          <rect
            key={i}
            x={4 + i * 16.5}
            y={12 + lift}
            width="12"
            height={22 - lift}
            rx="2"
            className="empty-art-col"
          />
        );
      })}
      <path d="M0 46.5h120" className="empty-art-axis" />
    </svg>
  );
}

export function EmptyState({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <EmptyArt />
      <h2 className="empty-title">{title}</h2>
      <p className="empty-body">{children}</p>
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}

export function Skeleton({
  width,
  height = 16,
  radius,
}: {
  width: number | string;
  height?: number;
  radius?: number;
}) {
  return (
    <span className="skeleton" style={{ width, height, borderRadius: radius }} aria-hidden="true" />
  );
}

/** A calm message in the flow. `attention` is announced (role="alert"), for errors that need action. */
export function Notice({
  tone = 'neutral',
  title,
  children,
  action,
}: {
  tone?: 'neutral' | 'attention';
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className={`notice notice-${tone}`} role={tone === 'attention' ? 'alert' : undefined}>
      <Icon name={tone === 'attention' ? 'warning' : 'info'} />
      <div className="notice-text">
        <p className="notice-title">{title}</p>
        {children && <p className="notice-body">{children}</p>}
      </div>
      {action && <div className="notice-action">{action}</div>}
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}
