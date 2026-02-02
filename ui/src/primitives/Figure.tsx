import { useEffect, useRef, useState } from 'react';
import { usePrefersReducedMotion } from '../media';
import type { Delta } from '../format';

/** A number that eases to its new value over `ms`; instant under reduced motion. */
export function useTween(value: number, ms = 200): number {
  const reduce = usePrefersReducedMotion();
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    if (reduce) {
      from.current = value;
      return;
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / ms);
      const v = a + (value - a) * (1 - (1 - k) ** 3);
      from.current = v;
      setShown(v);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
    };
  }, [value, ms, reduce]);
  return reduce ? value : shown;
}

export type FigureSize = 'display' | 'figure' | 'title' | 'popup';

/** A figure with its unit set smaller, such as 6 h 52 min. `label` is the spoken form. */
export function Figure({
  value,
  size = 'figure',
  label,
}: {
  value: string;
  size?: FigureSize;
  label?: string;
}) {
  const parts = value.split(/(\d+(?:\.\d+)?)/).filter(Boolean);
  return (
    <span className={`figure figure-${size}`} aria-label={label} role={label ? 'img' : undefined}>
      {parts.map((p, i) =>
        /^\d/.test(p) ? (
          <span key={i} className="figure-num">
            {p}
          </span>
        ) : (
          <span key={i} className={p.trim() === '%' ? 'figure-pct' : 'figure-unit'}>
            {p.trim()}
          </span>
        ),
      )}
    </span>
  );
}

export function DeltaGlyph({ direction }: { direction: 'up' | 'down' }) {
  return (
    <svg className="delta-glyph" width="8" height="8" viewBox="0 0 8 8" aria-hidden="true">
      {direction === 'up' ? <path d="M4 1 7.5 6.5h-7z" /> : <path d="M4 7 .5 1.5h7z" />}
    </svg>
  );
}

/**
 * Up and down drawn the same way, in the same colour: direction is information, not a verdict.
 * `null` is the first week, before there is anything to compare with.
 */
export function DeltaTag({
  delta,
  context = 'vs the week before',
  pending = 'Compared from Monday',
}: {
  delta: Delta | null;
  context?: string;
  pending?: string;
}) {
  if (!delta) return <span className="delta delta-pending">{pending}</span>;
  return (
    <span className="delta" title={delta.spoken}>
      <span className="visually-hidden">{delta.spoken}</span>
      <span aria-hidden="true" className="delta-visual">
        {delta.direction !== 'flat' && <DeltaGlyph direction={delta.direction} />}
        <span className="delta-amount">{delta.amount}</span>
        <span className="delta-context">{context}</span>
      </span>
    </span>
  );
}
