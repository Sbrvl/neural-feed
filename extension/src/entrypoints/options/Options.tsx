import { useEffect, useState } from 'react';
import type { SyntheticEvent } from 'react';
import { ServerFields } from '../../ui/ServerFields';
import { loadSetup, saveSetup } from '../../ui/setup';
import type { SetupChoice, SetupOutcome } from '../../ui/setup';
import './options.css';

export function Options() {
  const [choice, setChoice] = useState<SetupChoice>();
  const [outcome, setOutcome] = useState<SetupOutcome>();
  useEffect(() => {
    void loadSetup().then(setChoice);
  }, []);
  if (!choice) return <main className="options" aria-busy="true" />;

  const update = (patch: Partial<SetupChoice>) => {
    setChoice({ ...choice, ...patch });
  };
  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    void saveSetup(choice).then(setOutcome);
  };

  return (
    <main className="options">
      <h1>Options</h1>
      <form onSubmit={submit}>
        <fieldset className="options-group">
          <legend>How sessions run</legend>
          <label className="choice">
            <input
              type="radio"
              checked={choice.mode === 'demo'}
              onChange={() => {
                update({ mode: 'demo' });
              }}
            />
            <span>
              <strong>Demo mode</strong>
              <span>Bundled sample results. Nothing leaves this browser.</span>
            </span>
          </label>
          <label className="choice">
            <input
              type="radio"
              checked={choice.mode === 'server'}
              onChange={() => {
                update({ mode: 'server' });
              }}
            />
            <span>
              <strong>My server</strong>
              <span>A NeuralFeed service you run, on this machine or a host you choose.</span>
            </span>
          </label>
        </fieldset>
        {choice.mode === 'server' && (
          <fieldset className="options-group">
            <legend>Server</legend>
            <ServerFields serverUrl={choice.serverUrl} apiKey={choice.apiKey} onChange={update} />
          </fieldset>
        )}
        <label className="consent">
          <input
            type="checkbox"
            checked={choice.consent}
            onChange={(event) => {
              update({ consent: event.target.checked });
            }}
          />
          While a session runs, the video and audio of that tab are recorded and, with a server,
          sent only to it.
        </label>
        <div className="options-save">
          <button className="button button-primary" type="submit">
            Save
          </button>
          {outcome && (
            <p
              className={outcome.ok ? 'notice notice-success' : 'notice notice-error'}
              role="status"
            >
              {outcome.message}
            </p>
          )}
        </div>
      </form>
    </main>
  );
}
