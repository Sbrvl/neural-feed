import { NETWORKS } from '../../api/schema';
import { CALIBRATION_CLIPS } from '../../baseline';
import type { StoredClip } from '../../db';
import { networkDeltas } from '../../sessions';
import { PROFILE_LABEL, formatPercent, formatSigned, formatWhen } from '../../ui/format';
import { NETWORK_LABEL } from '../../ui/sentence';
import type { SessionView } from './model';

interface SessionDetailProps {
  session: SessionView | undefined;
  openClip: number | null;
  onOpenClip: (index: number) => void;
}

export function SessionDetail({ session, openClip, onOpenClip }: SessionDetailProps) {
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
                  aria-pressed={openClip === index}
                  aria-label={`Clip ${index + 1}, predicted sensory share ${formatPercent(clip.result.sensory_share)}`}
                  onClick={() => {
                    onOpenClip(index);
                  }}
                >
                  <span className="clip-bar">
                    <span style={{ height: formatPercent(clip.result.sensory_share) }} />
                  </span>
                  <span className="mono">{index + 1}</span>
                </button>
              </li>
            ))}
          </ol>
        </>
      ) : (
        <p className="placeholder">Select a session to see its clips.</p>
      )}
    </section>
  );
}

function NetworkBars({ deltas }: { deltas: Record<(typeof NETWORKS)[number], number> }) {
  return (
    <ul className="network-bars">
      {NETWORKS.map((network) => {
        const delta = deltas[network];
        const width = `${Math.min(Math.abs(delta), 1) * 50}%`;
        return (
          <li key={network}>
            <span className="network-name">{NETWORK_LABEL[network]}</span>
            <span className="network-track">
              <span
                className={delta < 0 ? 'network-fill below' : 'network-fill'}
                style={{ width }}
              />
            </span>
            <span className="mono network-value">{formatSigned(delta)}</span>
          </li>
        );
      })}
    </ul>
  );
}

interface ClipPanelProps {
  clips: StoredClip[];
  index: number;
  usual: StoredClip[];
  onClose: () => void;
  onStep: (step: 1 | -1) => void;
}

/** Board: Apple (panel slides in, nothing else moves). */
export function ClipPanel({ clips, index, usual, onClose, onStep }: ClipPanelProps) {
  const clip = clips[index];
  if (!clip) return null;
  const deltas = networkDeltas([clip], usual);
  return (
    <aside className="clip-panel" aria-label={`Clip ${index + 1} of ${clips.length}`}>
      <header className="clip-panel-header">
        <h3>
          Clip {index + 1} <span className="mono">of {clips.length}</span>
        </h3>
        <button className="button button-quiet" onClick={onClose} aria-label="Close clip panel">
          Close <kbd className="kbd">Esc</kbd>
        </button>
      </header>
      <dl className="clip-meta">
        <dt>Recorded</dt>
        <dd>{formatWhen(clip.recordedAt)}</dd>
        <dt>Length</dt>
        <dd className="mono">{Math.round(clip.result.duration_s)} s</dd>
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
    </aside>
  );
}
