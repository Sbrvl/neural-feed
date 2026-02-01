import { BASELINE_WINDOW } from '../../baseline';
import { sendMessage } from '../../protocol';
import { readSession } from '../../sessions';
import type { ErrorFix, SessionState } from '../../session';
import { modeSetting } from '../../settings';
import { useNow, useResults, useSessionState, useStored } from '../../ui/hooks';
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
  const [loaded] = useResults(async (repo) => {
    const usual = await repo.listRecent(BASELINE_WINDOW);
    // After a browser restart the last session is no longer in session storage: use the newest.
    const shown = sessionId ?? usual[0]?.sessionId;
    return [shown === undefined ? [] : await repo.listBySession(shown), usual] as const;
  }, sessionId ?? '');
  const now = useNow(state?.status === 'recording');
  if (!state || !mode) return <main className="popup" aria-busy="true" />;

  const reading =
    loaded.status === 'ready'
      ? (() => {
          const { relative, deltas } = readSession(...loaded.value);
          return { relative, sentence: describeSession(relative, deltas) };
        })()
      : null;

  return (
    <PopupView
      state={state}
      mode={mode}
      reading={reading}
      now={now}
      onToggle={() =>
        void (state.status === 'recording'
          ? sendMessage('stopSession', { reason: 'user' })
          : sendMessage('startSession'))
      }
      onFix={fix}
      onOpenDashboard={() =>
        void browser.tabs.create({ url: browser.runtime.getURL('/dashboard.html') })
      }
      onOpenOptions={() => void browser.runtime.openOptionsPage()}
    />
  );
}
