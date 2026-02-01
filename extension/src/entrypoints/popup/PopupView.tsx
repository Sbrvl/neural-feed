import type { Relative } from '../../baseline';
import type { Mode } from '../../settings';
import type { ErrorFix, SessionError, SessionState } from '../../session';
import { formatElapsed, formatSigned } from '../../ui/format';

export interface PopupActions {
  onToggle: () => void;
  onFix: (fix: ErrorFix) => void;
  onOpenDashboard: () => void;
  onOpenOptions: () => void;
}

export interface PopupViewProps extends PopupActions {
  state: SessionState;
  mode: Mode;
  /** Null while results load. */
  reading: { relative: Relative; sentence: string } | null;
  now: number;
  /** A start or stop is on its way to the background. */
  busy: boolean;
}

const FIX_LABEL: Record<Exclude<ErrorFix, 'none'>, string> = {
  openOptions: 'Open options',
  reloadTab: 'Reload tab',
};

function Headline({ relative }: { relative: Relative }) {
  if (relative.state === 'calibrating') {
    return (
      <div className="headline">
        <p className="headline-calibrating">
          Calibrating{' '}
          <span className="mono">
            · {relative.clips} of {relative.needed}
          </span>
        </p>
        <div className="calibration" aria-hidden="true">
          {Array.from({ length: relative.needed }, (_, n) => (
            <span key={n} className={n < relative.clips ? 'filled' : undefined} />
          ))}
        </div>
      </div>
    );
  }
  if (relative.state === 'empty') {
    return <p className="headline headline-calibrating">No clips yet</p>;
  }
  return (
    <p className="headline">
      <span className="headline-number">{formatSigned(relative.relative)}</span>
      <span className="headline-label">vs your usual</span>
    </p>
  );
}

function ErrorNotice({ error, onFix }: { error: SessionError; onFix: (fix: ErrorFix) => void }) {
  return (
    <div className="notice notice-error popup-error" role="alert">
      <p>{error.message}</p>
      {error.fix !== 'none' && (
        <button
          className="button"
          onClick={() => {
            onFix(error.fix);
          }}
        >
          {FIX_LABEL[error.fix]}
        </button>
      )}
    </div>
  );
}

function RecordingStrip({
  state,
  now,
}: {
  state: SessionState & { status: 'recording' };
  now: number;
}) {
  return (
    <div className="recording-strip" role="status">
      <span className="recording-dot" aria-hidden="true" />
      <span>Recording</span>
      <span className="mono">{formatElapsed(now - state.startedAt)}</span>
      <span className="recording-count mono">
        {state.clipCount} {state.clipCount === 1 ? 'clip' : 'clips'}
      </span>
    </div>
  );
}

export function PopupView(props: PopupViewProps) {
  const { state, mode, reading, now } = props;
  const recording = state.status === 'recording';
  return (
    <main className="popup">
      <header className="popup-header">
        <span className="wordmark">NeuralFeed</span>
        {mode === 'demo' && <span className="chip">Demo</span>}
        <button className="button button-quiet popup-options" onClick={props.onOpenOptions}>
          Options
        </button>
      </header>
      {recording && <RecordingStrip state={state} now={now} />}
      <section className="reading" aria-live="polite">
        {reading ? (
          <Headline relative={reading.relative} />
        ) : (
          <div className="skeleton headline-skeleton" />
        )}
        {reading && <p className="sentence">{reading.sentence}</p>}
        <p className="caveat">Model estimate, not a measurement.</p>
      </section>
      {state.error && <ErrorNotice error={state.error} onFix={props.onFix} />}
      <footer className="popup-actions">
        <button
          className={recording ? 'button toggle' : 'button button-primary toggle'}
          onClick={props.onToggle}
          disabled={props.busy}
        >
          {recording ? 'Stop session' : 'Start session'}
          <span className="shortcut" aria-label="Shortcut Alt Shift R">
            <kbd className="kbd">Alt</kbd>
            <kbd className="kbd">Shift</kbd>
            <kbd className="kbd">R</kbd>
          </span>
        </button>
        <button className="button button-quiet" onClick={props.onOpenDashboard}>
          Open dashboard
        </button>
      </footer>
    </main>
  );
}
