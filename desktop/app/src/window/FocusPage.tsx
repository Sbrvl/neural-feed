import { useEffect, useState } from 'react';
import { api, errorMessage, type Today } from '../api';
import { AppPicker } from '../AppPicker';
import { clockTime } from '../format';
import { Icon } from '../icons';
import { useNow } from '../useToday';

const LENGTHS = [25, 50, 90] as const;

function countdown(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1_000));
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

interface Props {
  today: Today | null;
  run: (action: () => Promise<unknown>) => void;
  onError: (message: string | null) => void;
}

export function FocusPage({ today, run, onError }: Props) {
  const now = useNow();
  const [minutes, setMinutes] = useState<number>(LENGTHS[0]);
  const [distractions, setDistractions] = useState<string[] | null>(null);

  useEffect(() => {
    api.getSettings().then(
      (settings) => {
        setDistractions(settings.distractionApps);
      },
      (caught: unknown) => {
        onError(errorMessage(caught));
      },
    );
  }, [onError]);

  const until = today?.focusUntil ?? null;
  const active = until !== null && until > now;

  return (
    <>
      <header className="page-head">
        <h1 className="t-title-1">Focus</h1>
        <p className="page-sub">
          A stretch of work with distracting apps out of the way. They are hidden, never quit.
        </p>
      </header>
      <div className="grid">
        <section className="card focus-card" aria-live="polite">
          {active ? (
            <>
              <p className="metric-label">Focus session</p>
              <p className="countdown mono">{countdown(until - now)}</p>
              <p className="page-sub">Until {clockTime(until)}</p>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  run(api.stopFocus);
                }}
              >
                End session
              </button>
            </>
          ) : (
            <>
              <p className="metric-label">Start a session</p>
              <div className="segmented" role="radiogroup" aria-label="Length">
                {LENGTHS.map((length) => (
                  <button
                    key={length}
                    type="button"
                    role="radio"
                    aria-checked={minutes === length}
                    className="segment"
                    onClick={() => {
                      setMinutes(length);
                    }}
                  >
                    {length} min
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  run(() => api.startFocus(minutes));
                }}
              >
                <Icon name="play" />
                Start focus
              </button>
            </>
          )}
        </section>
        <section className="card" aria-labelledby="distractions-title">
          <h2 id="distractions-title" className="card-title">
            Distracting apps
          </h2>
          <p className="card-text">
            Hidden while a session runs, as if you pressed Cmd-H. Click one in the Dock to bring it
            back. NeuralFeed never quits an app.
          </p>
          {distractions === null ? (
            <div aria-busy="true" />
          ) : (
            <AppPicker
              label="Find a distracting app"
              value={distractions}
              onError={onError}
              onChange={(next) => {
                api.setDistractionApps(next).then(
                  () => {
                    setDistractions(next);
                    onError(null);
                  },
                  (caught: unknown) => {
                    onError(errorMessage(caught));
                  },
                );
              }}
            />
          )}
        </section>
      </div>
    </>
  );
}
