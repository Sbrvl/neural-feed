import type { Today as TodayData } from './api';
import { clockTime } from './format';
import { Icon } from './icons';
import { ModeSummary } from './ModeSummary';

interface Props {
  today: TodayData | null;
  onPause: () => void;
  onResume: () => void;
  onOpenApp: () => void;
}

/** The tray panel's body: today so far, or the paused state. */
export function Today({ today, onPause, onResume, onOpenApp }: Props) {
  if (today === null) return <div className="panel-body" aria-busy="true" />;
  const paused = today.pausedUntil !== null;

  return (
    <>
      {today.misplaced && (
        <section className="move-card" role="status" aria-labelledby="move-title">
          <h2 id="move-title" className="move-title">
            <Icon name="warning" size={14} />
            Move NeuralFeed to Applications
          </h2>
          <p className="move-sub">
            It is running from the disk image or a temporary copy. Drag it into Applications and
            open it from there, so it can start at login and connect to your browser.
          </p>
        </section>
      )}
      {today.notices.length > 0 && (
        <ul className="notices" role="status">
          {today.notices.map((notice) => (
            <li key={notice} className="notice">
              <Icon name="warning" size={14} />
              {notice}
            </li>
          ))}
        </ul>
      )}
      {paused ? (
        <section className="panel-body paused view-enter" aria-live="polite">
          <span className="paused-icon" aria-hidden="true">
            <Icon name="pause" />
          </span>
          <p className="paused-title">Paused until {clockTime(today.pausedUntil ?? 0)}</p>
          <p className="paused-sub">Nothing is recorded until then.</p>
          <button type="button" className="btn btn-primary" onClick={onResume}>
            <Icon name="play" />
            Resume now
          </button>
        </section>
      ) : (
        <section className="panel-body view-enter">
          {today.focusUntil !== null && (
            <p className="focus-banner">
              <Icon name="target" size={14} />
              Focus until {clockTime(today.focusUntil)}
            </p>
          )}
          <ModeSummary today={today} />
        </section>
      )}
      <footer className="panel-foot">
        {!paused && (
          <button type="button" className="btn btn-quiet" onClick={onPause}>
            <Icon name="pause" />
            Pause for 1 hour
          </button>
        )}
        <button type="button" className="btn btn-secondary push-right" onClick={onOpenApp}>
          Open NeuralFeed
          <Icon name="arrowUpRight" />
        </button>
      </footer>
    </>
  );
}
