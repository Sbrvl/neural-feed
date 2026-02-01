import { useState } from 'react';
import { sendMessage } from '../../protocol';
import type { SessionError, SessionState } from '../../session';
import { PROFILE_LABEL, formatElapsed, formatPercent, formatRelative } from '../../ui/format';
import { useNow, useSessionState, useSessionSummary } from '../../ui/hooks';
import './popup.css';

function sessionIdOf(state: SessionState): string | null {
  return state.status === 'recording' ? state.sessionId : state.lastSessionId;
}

function FixAction({ error }: { error: SessionError }) {
  if (error.fix === 'openOptions') {
    return <button onClick={() => void browser.runtime.openOptionsPage()}>Open options</button>;
  }
  if (error.fix === 'reloadTab') {
    return <button onClick={() => void browser.tabs.reload()}>Reload tab</button>;
  }
  return null;
}

export function Popup() {
  const state = useSessionState();
  const summary = useSessionSummary(state ? sessionIdOf(state) : null);
  const now = useNow(state?.status === 'recording');
  const [busy, setBusy] = useState(false);
  if (!state) return <main className="popup" aria-busy="true" />;

  const recording = state.status === 'recording';
  const last = summary?.clips.at(-1);
  // Disabled until the background answers, so a double click cannot send a second start.
  const toggle = () => {
    setBusy(true);
    const sent = recording
      ? sendMessage('stopSession', { reason: 'user' })
      : sendMessage('startSession');
    void sent.finally(() => {
      setBusy(false);
    });
  };

  return (
    <main className="popup">
      <h1>NeuralFeed</h1>
      <p className="headline">{summary ? formatRelative(summary.relative) : '…'}</p>
      {last && (
        <p>
          Last clip: {formatPercent(last.result.sensory_share)} predicted sensory share,{' '}
          {PROFILE_LABEL[last.result.profile]}.
        </p>
      )}
      <p className="note">Model estimate, not a measurement.</p>
      {recording && (
        <p className="recording" role="status">
          Recording · {formatElapsed(now - state.startedAt)} · {state.clipCount} clips
        </p>
      )}
      {state.error && (
        <div className="error" role="alert">
          <p>{state.error.message}</p>
          <FixAction error={state.error} />
        </div>
      )}
      <button className="primary" onClick={toggle} disabled={busy}>
        {recording ? 'Stop session' : 'Start session'}
      </button>
      <button className="link" onClick={() => void browser.runtime.openOptionsPage()}>
        Options
      </button>
    </main>
  );
}
