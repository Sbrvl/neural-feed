import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage, type Today as TodayData } from './api';
import { dateLabel, dayStart } from './format';
import { Icon, Mark } from './icons';
import { Settings } from './Settings';
import { Today } from './Today';

const REFRESH_MS = 5_000;

export function App() {
  const [view, setView] = useState<'today' | 'settings'>('today');
  const [today, setToday] = useState<TodayData | null>(null);
  const [connected, setConnected] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [data, settings] = await Promise.all([
        api.today(dayStart(new Date())),
        api.getSettings(),
      ]);
      setToday(data);
      setConnected(settings.extensionId !== null);
      setError(null);
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }, []);

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    const first = window.setTimeout(tick, 0);
    const timer = window.setInterval(tick, REFRESH_MS);
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [refresh]);

  const run = (action: () => Promise<unknown>) => {
    action().then(refresh, (caught: unknown) => {
      setError(errorMessage(caught));
    });
  };

  return (
    <main className="panel" aria-label="NeuralFeed desktop">
      <header className="panel-head">
        {view === 'settings' ? (
          <button
            type="button"
            className="icon-btn"
            aria-label="Back to today"
            onClick={() => {
              setView('today');
              void refresh();
            }}
          >
            <Icon name="chevronLeft" />
          </button>
        ) : (
          <Mark />
        )}
        <span className="panel-title">{view === 'settings' ? 'Settings' : 'NeuralFeed'}</span>
        {view === 'today' && (
          <>
            <span className="panel-date mono">{dateLabel(new Date())}</span>
            <button
              type="button"
              className="icon-btn"
              aria-label="Settings"
              onClick={() => {
                setView('settings');
              }}
            >
              <Icon name="settings" />
            </button>
          </>
        )}
      </header>

      {error !== null && (
        <p className="notice" role="alert">
          <Icon name="warning" />
          <span>{error}</span>
        </p>
      )}

      {view === 'settings' ? (
        <Settings onError={setError} />
      ) : (
        <Today
          today={today}
          connected={connected}
          onPause={() => {
            run(() => api.pause(60));
          }}
          onResume={() => {
            run(api.resume);
          }}
          onOpenDashboard={() => {
            if (connected) run(api.openDashboard);
            else setView('settings');
          }}
        />
      )}
    </main>
  );
}
