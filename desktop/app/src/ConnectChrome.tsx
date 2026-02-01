import { useState, type SyntheticEvent } from 'react';
import { Button } from '@neuralfeed/ui';
import { api, errorMessage } from './api';

/** Chrome extension ids are 32 letters from a to p (validate_extension_id in the core). */
export const EXTENSION_ID = /^[a-p]{32}$/;

/**
 * Pastes an extension's id and writes the browser link for it in every Chromium browser found.
 * Each id connected stays allowed, so a store build and a development build can both connect.
 */
export function ConnectChrome({ savedId }: { savedId: string | null }) {
  const [id, setId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [browsers, setBrowsers] = useState<string[] | null>(null);
  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    const trimmed = id.trim();
    setBrowsers(null);
    if (!EXTENSION_ID.test(trimmed)) {
      setError('An extension ID is 32 letters from a to p. Copy it from the extension.');
      return;
    }
    setError(null);
    setBusy(true);
    api
      .connectChrome(trimmed)
      .then((names) => {
        setBrowsers(names);
        setId('');
      })
      .catch((caught: unknown) => {
        setError(errorMessage(caught));
      })
      .finally(() => {
        setBusy(false);
      });
  };
  return (
    <form className="connect-chrome" onSubmit={submit} noValidate>
      <label className="connect-chrome-label" htmlFor="extension-id">
        Extension ID
      </label>
      <span className="connect-chrome-field">
        <input
          id="extension-id"
          className="connect-chrome-input"
          value={id}
          placeholder={savedId ?? 'abcdefghijklmnopabcdefghijklmnop'}
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
          aria-invalid={error !== null}
          aria-describedby="extension-id-help"
          onChange={(e) => {
            setId(e.target.value);
          }}
        />
        <Button type="submit" size="sm" variant="secondary" disabled={busy || id.trim() === ''}>
          {busy ? 'Connecting…' : 'Connect'}
        </Button>
      </span>
      <small id="extension-id-help" className="connect-chrome-help">
        In Chrome, open NeuralFeed, Settings, Connect the Mac app, and copy the ID shown there.
        {savedId && ` Last connected: ${savedId}.`}
      </small>
      {error && (
        <p role="alert" className="mform-error">
          {error}
        </p>
      )}
      {browsers && (
        <p role="status" className="connect-chrome-done">
          Connected in {browsers.join(', ')}. Reload the extension in chrome://extensions.
        </p>
      )}
    </form>
  );
}
