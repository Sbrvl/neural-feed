import { grow, WEEKDAYS } from './useWidth';

/** Seven micro columns under a number tile, Monday first. */
export function DayColumns({
  values,
  format,
  highlight,
}: {
  /** Null is a day without data: a gap, not a zero. */
  values: readonly (number | null)[];
  format: (value: number) => string;
  highlight?: number;
}) {
  const max = Math.max(...values.map((v) => v ?? 0), Number.EPSILON);
  const text = (v: number | null) => (v === null ? 'no data' : format(v));
  return (
    <div className="days">
      <div
        className="days-plot"
        role="img"
        aria-label={values.map((v, i) => `${WEEKDAYS[i] ?? ''} ${text(v)}`).join(', ')}
      >
        {values.map((v, i) => (
          <span
            key={i}
            className={`days-col${i === highlight ? ' is-highlight' : ''}${v === null ? ' is-gap' : ''}`}
            title={`${WEEKDAYS[i] ?? ''}: ${text(v)}`}
          >
            <span
              className="days-bar"
              style={{ ...grow(i), height: `${!v ? 0 : Math.max(8, (v / max) * 100)}%` }}
            />
          </span>
        ))}
      </div>
      <div className="days-labels" aria-hidden="true">
        {WEEKDAYS.map((d) => (
          <span key={d}>{d[0]}</span>
        ))}
      </div>
    </div>
  );
}
