import { useRef } from 'react';
import type { ReactNode } from 'react';

export function AboutModel() {
  return (
    <section id="about" className="section prose" aria-labelledby="about-title">
      <h2 id="about-title">About the model</h2>
      <p>
        TRIBE v2, a research model from Meta, predicts the fMRI response of an average brain to a
        video from its images, sound and speech. NeuralFeed groups those predictions into the seven
        networks of the Schaefer 2018 atlas. Sensory share is the visual and motor networks&apos;
        part of the total. &ldquo;Vs your usual&rdquo; compares a session&apos;s mean sensory share
        with the median of your last 50 clips.
      </p>
      <h3>Limits</h3>
      <ul>
        <li>It predicts an average brain, not yours. Nothing here reads your brain.</li>
        <li>
          An independent study (arXiv 2607.01400) found its predictions tracked viewing behaviour no
          better than simple motion and loudness measures. Sensory share may mostly follow how much
          moves on screen and how loud a clip is.
        </li>
        <li>
          Its language features are English, so speech in other languages is handled less well.
        </li>
        <li>Results are estimates for curiosity, never a diagnosis.</li>
      </ul>
      <h3>License and citation</h3>
      <p>
        TRIBE v2 is licensed CC BY-NC 4.0, so any server running it must be non-commercial.
        NeuralFeed&apos;s own code is MIT.
      </p>
      <p className="citation">
        d&apos;Ascoli, S., Rapin, J., Benchetrit, Y., Brooks, T., Begany, K., Raugel, J., Banville,
        H., King, J.-R. (2026). A foundation model of vision, audition, and language for in-silico
        neuroscience. arXiv:2605.04326.
      </p>
    </section>
  );
}

function ConfirmDialog({
  dialog,
  clipCount,
  onConfirm,
}: {
  dialog: React.RefObject<HTMLDialogElement | null>;
  clipCount: number;
  onConfirm: () => void;
}) {
  return (
    <dialog ref={dialog} className="dialog" aria-labelledby="delete-title">
      <h3 id="delete-title">Delete everything?</h3>
      <p>
        This removes all {clipCount} results, from demo and server sessions, and any recorded clips
        still waiting for upload. It cannot be undone.
      </p>
      <form method="dialog" className="dialog-actions">
        <button className="button" value="cancel" autoFocus>
          Cancel
        </button>
        <button className="button button-primary" value="delete" onClick={onConfirm}>
          Delete everything
        </button>
      </form>
    </dialog>
  );
}

export function DataSection(props: {
  clipCount: number;
  onExport: () => void;
  onDelete: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <section id="data" className="section" aria-labelledby="data-title">
      <h2 id="data-title">Data</h2>
      <p className="section-lead">
        Results stay in this browser. Export them as JSON, or delete them all.
      </p>
      <div className="data-actions">
        <button className="button" onClick={props.onExport} disabled={props.clipCount === 0}>
          Export JSON
        </button>
        <button
          className="button"
          disabled={props.clipCount === 0}
          onClick={() => dialog.current?.showModal()}
        >
          Delete everything
        </button>
      </div>
      <ConfirmDialog dialog={dialog} clipCount={props.clipCount} onConfirm={props.onDelete} />
    </section>
  );
}

export function EmptyState({ demo, onLoadSample }: { demo: boolean; onLoadSample: () => void }) {
  return (
    <section id="overview" className="section empty" aria-labelledby="empty-title">
      <h2 id="empty-title">No sessions yet</h2>
      <p className="section-lead">
        Open Instagram, TikTok or YouTube Shorts and press <kbd className="kbd">Alt</kbd>{' '}
        <kbd className="kbd">Shift</kbd> <kbd className="kbd">R</kbd> to start a session.
      </p>
      {demo && (
        <button className="button button-primary" onClick={onLoadSample}>
          Load sample history
        </button>
      )}
    </section>
  );
}

export function LoadingState() {
  return (
    <section className="section" aria-busy="true" aria-label="Loading your history">
      <div className="skeleton" style={{ width: 220, height: 56 }} />
      <div className="tiles">
        {[0, 1, 2].map((n) => (
          <div key={n} className="skeleton" style={{ height: 76 }} />
        ))}
      </div>
      <div className="skeleton" style={{ height: 240 }} />
    </section>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <section className="section" role="alert">
      <h2>Your history could not be read</h2>
      <p className="notice notice-error">{message}</p>
      <button className="button" onClick={onRetry}>
        Try again
      </button>
    </section>
  );
}

const SHORTCUTS: [ReactNode, string][] = [
  [<kbd className="kbd">j</kbd>, 'Next clip'],
  [<kbd className="kbd">k</kbd>, 'Previous clip'],
  [<kbd className="kbd">/</kbd>, 'Search sessions'],
  [<kbd className="kbd">Esc</kbd>, 'Close the clip panel'],
  [<kbd className="kbd">?</kbd>, 'Show these shortcuts'],
];

export function ShortcutsDialog({ dialog }: { dialog: React.RefObject<HTMLDialogElement | null> }) {
  return (
    <dialog ref={dialog} className="dialog" aria-labelledby="shortcuts-title">
      <h3 id="shortcuts-title">Keyboard shortcuts</h3>
      <dl className="shortcut-list">
        {SHORTCUTS.map(([keys, label]) => (
          <div key={label}>
            <dt>{keys}</dt>
            <dd>{label}</dd>
          </div>
        ))}
      </dl>
      <form method="dialog" className="dialog-actions">
        <button className="button">Close</button>
      </form>
    </dialog>
  );
}
