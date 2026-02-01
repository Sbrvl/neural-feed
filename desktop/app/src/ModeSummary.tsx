import type { CSSProperties } from 'react';
import type { Mode, Today } from './api';
import { activeShare, durationParts, durationText, MODE_LABELS, modeRows, totalMs } from './format';
import { Icon } from './icons';

export const modeColour = (mode: Mode) => `var(--mode-${mode.replace('_', '-')})`;

export function Figure({ parts }: { parts: [string, string][] }) {
  return (
    <span className="figure">
      {parts.map(([value, unit]) => (
        <span key={unit}>
          {value}
          <span className="figure-unit">{unit}</span>
        </span>
      ))}
    </span>
  );
}

/** Today's app time: headline figures, what counts now, the mode bar and the mode list. */
export function ModeSummary({ today }: { today: Today }) {
  const rows = modeRows(today.byMode);
  const total = totalMs(today.byMode);
  const share = activeShare(today.byMode);

  return (
    <div className="mode-summary">
      <div className="hero" aria-label="Today on this computer">
        <div>
          <p className="metric-label">In apps today</p>
          <Figure parts={durationParts(total)} />
        </div>
        <div>
          <p className="metric-label">Active share</p>
          <Figure parts={share === null ? [['–', '']] : [[String(share), '%']]} />
        </div>
      </div>

      <p className="now" aria-live="polite">
        {today.current === null ? (
          <>
            <span className="now-dot now-dot-idle" aria-hidden="true" />
            Not counting right now
          </>
        ) : (
          <>
            <span
              className="now-dot now-dot-live"
              style={{ '--dot': modeColour(today.current) } as CSSProperties}
              aria-hidden="true"
            />
            Now: {MODE_LABELS[today.current]}
          </>
        )}
      </p>

      {rows.length === 0 ? (
        <div className="empty">
          <p className="empty-title">Nothing yet today</p>
          <p className="empty-sub">
            Time in editors, PDF readers, e-books and chat apps shows up here. Browser time comes
            from the extension.
          </p>
        </div>
      ) : (
        <>
          <div
            className="mode-bar"
            role="img"
            aria-label={rows
              .map((row) => `${MODE_LABELS[row.mode]} ${durationText(row.ms)}`)
              .join(', ')}
          >
            {rows.map((row) => (
              <span key={row.mode} style={{ flexGrow: row.ms, background: modeColour(row.mode) }} />
            ))}
          </div>
          <ul className="mode-list">
            {rows.map((row) => (
              <li key={row.mode}>
                <span
                  className="swatch"
                  style={{ background: modeColour(row.mode) }}
                  aria-hidden="true"
                />
                <span className="mode-name">{MODE_LABELS[row.mode]}</span>
                <span className="mode-share mono muted">{Math.round((row.ms / total) * 100)}%</span>
                <span className="mode-time mono">{durationText(row.ms)}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      <p className="fine">
        <Icon name="lock" size={12} />
        Only the kind of app and the minutes; browsers and idle time are left out. Never window
        titles or what is on screen.
      </p>
    </div>
  );
}
