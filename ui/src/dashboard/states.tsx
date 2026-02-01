import type { ReactNode } from 'react';
import type { DataState } from '../data';
import { Button } from '../primitives/Button';
import { Notice, Skeleton } from '../primitives/States';

/** A page-shaped placeholder, so nothing jumps when the numbers arrive. */
export function PageSkeleton({ label, tiles = 4 }: { label: string; tiles?: number }) {
  return (
    <div className="page" aria-busy="true" aria-label={label}>
      <header className="page-head">
        <div className="page-head-text">
          <Skeleton width={220} height={16} />
          <Skeleton width={180} height={36} />
        </div>
      </header>
      <section className="hero">
        <div className="hero-figure">
          <Skeleton width={96} height={16} />
          <Skeleton width={150} height={64} />
          <Skeleton width={150} height={16} />
        </div>
        <div className="hero-side">
          <Skeleton width="80%" height={26} />
          <Skeleton width="55%" height={26} />
        </div>
      </section>
      <section className={`tiles tiles-${tiles}`}>
        {Array.from({ length: tiles }, (_, i) => (
          <div className="tile" key={i}>
            <Skeleton width={110} height={16} />
            <Skeleton width={64} height={32} />
            <Skeleton width={120} height={14} />
          </div>
        ))}
      </section>
    </div>
  );
}

/** Loading, error and ready for one screen's data. */
export function Loaded<T>({
  state,
  label,
  tiles,
  children,
}: {
  state: DataState<T> & { retry: () => void };
  /** What is loading, for screen readers: "Loading today". */
  label: string;
  tiles?: number;
  children: (data: T) => ReactNode;
}) {
  if (state.status === 'loading') return <PageSkeleton label={label} tiles={tiles} />;
  if (state.status === 'error')
    return (
      <div className="page">
        <Notice
          tone="attention"
          title="This couldn’t be read"
          action={
            <Button icon="refresh" onClick={state.retry}>
              Try again
            </Button>
          }
        >
          The browser’s local database didn’t answer. Nothing was lost, and recording continues.
        </Notice>
      </div>
    );
  return <>{children(state.data)}</>;
}
