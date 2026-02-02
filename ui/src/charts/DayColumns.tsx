import { grow, WEEKDAYS } from './useWidth';

/** Seven micro columns under a number tile, Monday first. */
export function DayColumns({
  values,
  format,
  highlight,
}: {
  values: readonly number[];
  format: (value: number) => string;
  highlight?: number;
}) {
  const max = Math.max(...values, Number.EPSILON);
  return (
    <div className="days">
      <div
        className="days-plot"
        role="img"
        aria-label={values.map((v, i) => `${WEEKDAYS[i] ?? ''} ${format(v)}`).join(', ')}
      >
        {values.map((v, i) => (
          <span
            key={i}
            className={`days-col${i === highlight ? ' is-highlight' : ''}`}
            title={`${WEEKDAYS[i] ?? ''}: ${format(v)}`}
          >
            <span
              className="days-bar"
              style={{ ...grow(i), height: `${v === 0 ? 0 : Math.max(8, (v / max) * 100)}%` }}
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
