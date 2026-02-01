import { useState } from 'react';
import { BASELINE_WINDOW } from '../../baseline';
import { sendMessage } from '../../protocol';
import { readSession } from '../../sessions';
import type { ErrorFix, SessionState } from '../../session';
import { modeSetting } from '../../settings';
import { useNow, useResults, useSessionState, useStored } from '../../ui/hooks';
import { PLATFORM_LABEL, formatDay } from '../../ui/format';
import { describeSession } from '../../ui/sentence';
import { PopupView } from './PopupView';
import './popup.css';

function sessionIdOf(state: SessionState): string | null {
  return state.status === 'recording' ? state.sessionId : state.lastSessionId;
}

function fix(action: ErrorFix): void {
  if (action === 'openOptions') void browser.runtime.openOptionsPage();
  if (action === 'reloadTab') void browser.tabs.reload();
}

export function Popup() {
  const state = useSessionState();
  const mode = useStored(modeSetting);
  const sessionId = state ? sessionIdOf(state) : null;
  const [loaded, retry] = useResults(
    async (repo) => {
      // After a browser restart the last session is no longer in session storage: use the newest.
      const shown =
        sessionId ?? (await repo.listRecent(1, await modeSetting.getValue()))[0]?.sessionId;
      const clips = shown === undefined ? [] : await repo.listBySession(shown);
      // "Your usual" comes from results of the same source as the session shown.
      const source = clips[0]?.source ?? (await modeSetting.getValue());
      return [clips, await repo.listRecent(BASELINE_WINDOW, source)] as const;
    },
    `${sessionId ?? ''}:${mode ?? ''}`,
  );
  const now = useNow(state?.status === 'recording');
  const [busy, setBusy] = useState(false);
  if (!state || !mode) return <main className="popup" aria-busy="true" />;

  const reading =
    loaded.status === 'ready'
      ? (() => {
          const { relative, deltas } = readSession(...loaded.value);
          const first = loaded.value[0][0];
          const context = first
            ? `${PLATFORM_LABEL[first.platform]} · ${formatDay(first.recordedAt)}`
            : null;
          return { relative, sentence: describeSession(relative, deltas), context };
        })()
      : null;

  return (
    <PopupView
      state={state}
      mode={mode}
      reading={reading}
      failed={loaded.status === 'error'}
      onRetry={retry}
      now={now}
      busy={busy}
      onToggle={() => {
        // Disabled until the background answers, so a double click cannot send a second start.
        setBusy(true);
        const sent =
          state.status === 'recording'
            ? sendMessage('stopSession', { reason: 'user' })
            : sendMessage('startSession');
        void sent.finally(() => {
          setBusy(false);
        });
      }}
      onFix={fix}
      onOpenDashboard={() =>
        void browser.tabs.create({ url: browser.runtime.getURL('/dashboard.html') })
      }
      onOpenOptions={() => void browser.runtime.openOptionsPage()}
    />
  );
}
