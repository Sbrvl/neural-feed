import { useEffect, useState } from 'react';
import type { SyntheticEvent } from 'react';
import {
  apiKeySetting,
  consentAcceptedAtSetting,
  modeSetting,
  onboardingDoneSetting,
  serverUrlSetting,
} from '../../settings';
import type { Mode } from '../../settings';
import { checkServer } from '../../ui/server-connection';
import './options.css';

interface Form {
  mode: Mode;
  serverUrl: string;
  apiKey: string;
  consent: boolean;
}

async function loadForm(): Promise<Form> {
  const [mode, serverUrl, apiKey, consentAcceptedAt] = await Promise.all([
    modeSetting.getValue(),
    serverUrlSetting.getValue(),
    apiKeySetting.getValue(),
    consentAcceptedAtSetting.getValue(),
  ]);
  return { mode, serverUrl, apiKey, consent: consentAcceptedAt !== null };
}

async function saveForm(form: Form): Promise<string> {
  if (form.mode === 'demo') {
    await modeSetting.setValue('demo');
    await onboardingDoneSetting.setValue(true);
    return 'Saved. Sessions use bundled sample results.';
  }
  if (!form.consent) return 'Tick the box to confirm what is sent to your server.';
  const check = await checkServer(form);
  if (!check.ok) return check.message;
  await Promise.all([
    serverUrlSetting.setValue(check.serverUrl),
    apiKeySetting.setValue(check.apiKey),
    consentAcceptedAtSetting.setValue(Date.now()),
    modeSetting.setValue('server'),
    onboardingDoneSetting.setValue(true),
  ]);
  return `Saved. Server reachable (${check.info.backend} backend, scoring ${check.info.scoring_version}); the API key is checked on the first upload.`;
}

export function Options() {
  const [form, setForm] = useState<Form>();
  const [status, setStatus] = useState('');
  useEffect(() => {
    void loadForm().then(setForm);
  }, []);
  if (!form) return <main aria-busy="true" />;

  const update = (patch: Partial<Form>) => {
    setForm({ ...form, ...patch });
  };
  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    void saveForm(form).then(setStatus);
  };
  const test = () => {
    void checkServer(form).then((check) => {
      setStatus(
        check.ok
          ? `Server reachable: ${check.info.backend} backend. The API key is checked on the first upload.`
          : check.message,
      );
    });
  };

  return (
    <main className="options">
      <h1>NeuralFeed options</h1>
      <form onSubmit={submit}>
        <fieldset>
          <legend>Mode</legend>
          <label>
            <input
              type="radio"
              checked={form.mode === 'demo'}
              onChange={() => {
                update({ mode: 'demo' });
              }}
            />
            Demo: bundled sample results, nothing leaves the browser
          </label>
          <label>
            <input
              type="radio"
              checked={form.mode === 'server'}
              onChange={() => {
                update({ mode: 'server' });
              }}
            />
            My server
          </label>
        </fieldset>
        {form.mode === 'server' && (
          <fieldset>
            <legend>Server</legend>
            <label>
              Server URL
              <input
                type="url"
                value={form.serverUrl}
                placeholder="http://localhost:8000"
                onChange={(event) => {
                  update({ serverUrl: event.target.value });
                }}
              />
            </label>
            <label>
              API key
              <input
                type="password"
                autoComplete="off"
                value={form.apiKey}
                onChange={(event) => {
                  update({ apiKey: event.target.value });
                }}
              />
            </label>
            <label>
              <input
                type="checkbox"
                checked={form.consent}
                onChange={(event) => {
                  update({ consent: event.target.checked });
                }}
              />
              Send the video and audio of the tab I start a session in to this server, only while a
              session runs.
            </label>
            <button type="button" onClick={test}>
              Test connection
            </button>
          </fieldset>
        )}
        <button type="submit">Save</button>
        <p role="status">{status}</p>
      </form>
    </main>
  );
}
