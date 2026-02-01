import { useRef, useState } from 'react';
import { Notice } from './Notice';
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
  // Only the latest test may report; an edit or a newer test makes older ones stale.
  const latestTest = useRef(0);
  const change = (patch: { serverUrl?: string; apiKey?: string }) => {
    latestTest.current += 1;
    setTest({ kind: 'idle' });
    onChange(patch);
  };
  const runTest = () => {
    const token = ++latestTest.current;
    setTest({ kind: 'testing' });
    void checkServer({ serverUrl, apiKey }).then((check) => {
      if (token !== latestTest.current) return;
      setTest({
        kind: 'done',
        ok: check.ok,
        message: check.ok
          ? `Connected: ${check.info.backend} backend, scoring ${check.info.scoring_version}. ${check.apiKey ? 'Key accepted.' : 'No key needed.'}`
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
            change({ serverUrl: event.target.value });
          }}
        />
      </label>
      <label className="field">
        <span>
          API key <span className="field-hint">(leave empty if your server has none)</span>
        </span>
        <input
          className="input"
          type="password"
          autoComplete="off"
          value={apiKey}
          onChange={(event) => {
            change({ apiKey: event.target.value });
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
        {test.kind === 'done' && <Notice ok={test.ok}>{test.message}</Notice>}
      </div>
    </div>
  );
}
