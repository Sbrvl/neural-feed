import { useState } from 'react';
import { checkServer } from './server-connection';

interface ServerFieldsProps {
  serverUrl: string;
  apiKey: string;
  onChange: (patch: { serverUrl?: string; apiKey?: string }) => void;
}

type TestState =
  { kind: 'idle' } | { kind: 'testing' } | { kind: 'done'; ok: boolean; message: string };

/** Server URL, API key and a connection test with clear success and error states. */
export function ServerFields({ serverUrl, apiKey, onChange }: ServerFieldsProps) {
  const [test, setTest] = useState<TestState>({ kind: 'idle' });
  const runTest = () => {
    setTest({ kind: 'testing' });
    void checkServer({ serverUrl, apiKey }).then((check) => {
      setTest({
        kind: 'done',
        ok: check.ok,
        message: check.ok
          ? `Server reachable: ${check.info.backend} backend, scoring ${check.info.scoring_version}. The key is checked on the first upload.`
          : check.message,
      });
    });
  };
  return (
    <div className="server-fields">
      <label className="field">
        Server URL
        <input
          className="input"
          type="url"
          value={serverUrl}
          placeholder="http://localhost:8000"
          onChange={(event) => {
            onChange({ serverUrl: event.target.value });
          }}
        />
      </label>
      <label className="field">
        API key
        <input
          className="input"
          type="password"
          autoComplete="off"
          value={apiKey}
          onChange={(event) => {
            onChange({ apiKey: event.target.value });
          }}
        />
      </label>
      <div className="server-test">
        <button
          className="button"
          type="button"
          onClick={runTest}
          disabled={test.kind === 'testing'}
        >
          {test.kind === 'testing' ? 'Testing…' : 'Test connection'}
        </button>
        {test.kind === 'done' && (
          <p className={test.ok ? 'notice notice-success' : 'notice notice-error'} role="status">
            {test.message}
          </p>
        )}
      </div>
    </div>
  );
}
