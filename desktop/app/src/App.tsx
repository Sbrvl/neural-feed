import { useState } from 'react';
import { api } from './api';
import { dateLabel } from './format';
import { Icon, Mark } from './icons';
import { Settings } from './Settings';
import { Today } from './Today';
import { useToday } from './useToday';

/** The tray panel. */
export function App() {
  const [view, setView] = useState<'today' | 'settings'>('today');
  const { today, error, setError, run } = useToday();

  return (
    <main className="panel" aria-label="NeuralFeed">
      <header className="panel-head">
        {view === 'settings' ? (
          <button
            type="button"
            className="icon-btn"
            aria-label="Back to today"
            onClick={() => {
              setView('today');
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
        <div className="panel-body">
          <Settings onError={setError} />
        </div>
      ) : (
        <Today
          today={today}
          onPause={() => {
            run(() => api.pause(60));
          }}
          onResume={() => {
            run(api.resume);
          }}
          onOpenApp={() => {
            run(() => api.openWindow('today'));
          }}
        />
      )}
    </main>
  );
}
