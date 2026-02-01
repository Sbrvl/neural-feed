import type { Relative } from '../../baseline';
import type { Mode } from '../../settings';
import type { ErrorFix, SessionError, SessionState } from '../../session';
import { formatElapsed, formatSigned } from '../../ui/format';
import { Notice } from '../../ui/Notice';
import { ShortcutHint } from '../../ui/ShortcutHint';

export interface PopupActions {
  onToggle: () => void;
  onFix: (fix: ErrorFix) => void;
  onOpenDashboard: () => void;
  onOpenOptions: () => void;
  onRetry: () => void;
}

export interface PopupViewProps extends PopupActions {
  state: SessionState;
  mode: Mode;
  /** Null while results load. `context` names the session shown, e.g. "TikTok · Fri 18 Dec". */
  reading: { relative: Relative; sentence: string; context: string | null } | null;
  /** Stored results could not be read. */
  failed: boolean;
  now: number;
  /** A start or stop is on its way to the background. */
  busy: boolean;
}

const FIX_LABEL: Record<Exclude<ErrorFix, 'none'>, string> = {
  openOptions: 'Open options',
  reloadTab: 'Reload tab',
};

function Headline({ relative, context }: { relative: Relative; context: string | null }) {
  if (relative.state === 'calibrating') {
    return (
      <div className="headline">
        <p className="headline-calibrating">
          Calibrating{' '}
          <span className="count">
            {relative.clips}/{relative.needed}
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
      {context && <span className="headline-context">Last session · {context}</span>}
      <span className="headline-number">{formatSigned(relative.relative)}</span>
      <span className="headline-label">vs your usual</span>
    </p>
  );
}

function ErrorNotice({ error, onFix }: { error: SessionError; onFix: (fix: ErrorFix) => void }) {
  return (
    <Notice ok={false}>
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
    </Notice>
  );
}

function ReadingBody({ props }: { props: PopupViewProps }) {
  if (props.failed) {
    return (
      <Notice ok={false}>
        <p>Your results could not be read from this browser&apos;s storage.</p>
        <button className="button" onClick={props.onRetry}>
          Try again
        </button>
      </Notice>
    );
  }
  if (!props.reading) return <div className="skeleton headline-skeleton" />;
  return (
    <>
      <Headline relative={props.reading.relative} context={props.reading.context} />
      <p className="sentence">{props.reading.sentence}</p>
    </>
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
  const { state, mode, now } = props;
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
        <ReadingBody props={props} />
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
          <ShortcutHint />
        </button>
        <button className="button button-quiet" onClick={props.onOpenDashboard}>
          Open dashboard
        </button>
      </footer>
    </main>
  );
}
