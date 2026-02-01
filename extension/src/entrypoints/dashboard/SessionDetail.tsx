import { useEffect, useRef } from 'react';
import { NETWORKS } from '../../api/schema';
import type { Network } from '../../api/schema';
import { CALIBRATION_CLIPS } from '../../baseline';
import type { StoredClip } from '../../storage/db';
import { networkDeltas } from '../../sessions';
import { PROFILE_LABEL, formatPercent, formatSigned, formatWhen } from '../../ui/format';
import { NETWORK_LABEL } from '../../ui/sentence';
import type { SessionView } from './model';

interface SessionDetailProps {
  session: SessionView | undefined;
  /** Median sensory share of your usual, drawn as a reference line; null while calibrating. */
  usualShare: number | null;
  openClip: number | null;
  onOpenClip: (index: number) => void;
}

export function SessionDetail({ session, usualShare, openClip, onOpenClip }: SessionDetailProps) {
  return (
    <section id="session" className="section" aria-labelledby="session-title">
      <h2 id="session-title">Session detail</h2>
      {session ? (
        <>
          <p className="section-lead">
            {session.label} · {session.clips.length} clips. Select a clip, or press{' '}
            <kbd className="kbd">j</kbd> and <kbd className="kbd">k</kbd>.
          </p>
          <ol className="clip-strip">
            {session.clips.map((clip, index) => (
              <li key={clip.clipId}>
                <button
                  className="clip-tile"
                  data-clip-index={index}
                  aria-pressed={openClip === index}
                  aria-label={`Clip ${String(index + 1)}, predicted sensory share ${formatPercent(clip.result.sensory_share)}`}
                  onClick={() => {
                    onOpenClip(index);
                  }}
                >
                  <span className="clip-bar">
                    {usualShare !== null && (
                      <span className="clip-usual" style={{ bottom: formatPercent(usualShare) }} />
                    )}
                    <span
                      className="clip-fill"
                      style={{ height: formatPercent(clip.result.sensory_share) }}
                    />
                  </span>
                  <span className="mono">{formatPercent(clip.result.sensory_share)}</span>
                </button>
              </li>
            ))}
          </ol>
          {usualShare !== null && (
            <p className="caveat">
              Bars show each clip&apos;s predicted sensory share; the dashed line is your usual.
            </p>
          )}
        </>
      ) : (
        <p className="placeholder">No session matches the filters above.</p>
      )}
    </section>
  );
}

/** Deltas beyond this still fill the bar; the value label shows the real number. */
const BAR_DOMAIN = 0.25;

function NetworkBars({ deltas }: { deltas: Record<Network, number> }) {
  return (
    <div className="network-chart">
      <ul className="network-bars">
        {NETWORKS.map((network) => {
          const delta = deltas[network];
          const width = `${String((Math.min(Math.abs(delta), BAR_DOMAIN) / BAR_DOMAIN) * 50)}%`;
          return (
            <li key={network}>
              <span className="network-name">{NETWORK_LABEL[network]}</span>
              <span className="mono network-value">{formatSigned(delta)}</span>
              <span className="network-track" aria-hidden="true">
                <span
                  className={delta < 0 ? 'network-fill below' : 'network-fill'}
                  style={{ width }}
                />
              </span>
            </li>
          );
        })}
      </ul>
      <p className="network-axis mono" aria-hidden="true">
        <span>{formatSigned(-BAR_DOMAIN)}</span>
        <span>your usual</span>
        <span>{formatSigned(BAR_DOMAIN)}</span>
      </p>
    </div>
  );
}

interface ClipPanelProps {
  clips: StoredClip[];
  index: number;
  usual: StoredClip[];
  onClose: () => void;
  onStep: (step: 1 | -1) => void;
}

/**
 * A modal side sheet: focus moves into it, the page behind is inert, and Esc or a click on the
 * backdrop closes it. Board: Apple (the panel slides in, nothing else moves).
 */
export function ClipPanel({ clips, index, usual, onClose, onStep }: ClipPanelProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const panel = dialog.current;
    if (panel && !panel.open) panel.showModal();
  }, []);
  useEffect(() => {
    heading.current?.focus();
  }, [index]);
  const clip = clips[index];
  if (!clip) return null;
  const deltas = networkDeltas([clip], usual);
  const close = () => {
    dialog.current?.close();
  };
  return (
    <dialog
      ref={dialog}
      className="clip-panel"
      aria-labelledby="clip-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialog.current) close();
      }}
    >
      <header className="clip-panel-header">
        <h3 id="clip-title" ref={heading} tabIndex={-1}>
          Clip {index + 1} <span className="clip-of">of {clips.length}</span>
        </h3>
        <button className="button button-quiet" onClick={close} aria-label="Close clip panel">
          Close <kbd className="kbd">Esc</kbd>
        </button>
      </header>
      <dl className="clip-meta">
        <dt>Recorded</dt>
        <dd>{formatWhen(clip.recordedAt)}</dd>
        <dt>Length</dt>
        <dd>{Math.round(clip.result.duration_s)} s</dd>
        <dt>Sensory share</dt>
        <dd className="mono">{formatPercent(clip.result.sensory_share)}</dd>
        <dt>Profile</dt>
        <dd>{PROFILE_LABEL[clip.result.profile]}</dd>
      </dl>
      <h4>Networks vs your usual</h4>
      {deltas ? (
        <NetworkBars deltas={deltas} />
      ) : (
        <p className="placeholder">Bars appear after {CALIBRATION_CLIPS} clips set your usual.</p>
      )}
      <p className="caveat">
        Each bar compares this clip&apos;s predicted share for a network with your usual share.
        Model estimate, not a measurement.
      </p>
      <nav className="clip-panel-nav">
        <button
          className="button"
          disabled={index === 0}
          onClick={() => {
            onStep(-1);
          }}
        >
          Previous <kbd className="kbd">k</kbd>
        </button>
        <button
          className="button"
          disabled={index === clips.length - 1}
          onClick={() => {
            onStep(1);
          }}
        >
          Next <kbd className="kbd">j</kbd>
        </button>
      </nav>
    </dialog>
  );
}
