import { useState, type SyntheticEvent } from 'react';
import { Button } from '@neuralfeed/ui';
import { api, errorMessage, type BrowserLink } from './api';

/** Chrome extension ids are 32 letters from a to p (validate_extension_id in the core). */
export const EXTENSION_ID = /^[a-p]{32}$/;

/** Unreadable link files that were moved aside. */
const backups = (links: BrowserLink[]) =>
  links
    .filter((link) => link.backup !== null)
    .map(
      (link) =>
        `${link.browser}'s old link file could not be read; it was kept as ${link.backup ?? ''}.`,
    )
    .join(' ');

/** The browsers that could not be connected, and why. */
const failures = (links: BrowserLink[]) =>
  links
    .filter((link) => link.error !== null)
    .map((link) => `${link.browser} failed: ${link.error ?? ''}.`)
    .join(' ');

/**
 * Pastes an extension's id and writes the browser link for it in every Chromium browser found.
 * Each id connected stays allowed, so a store build and a development build can both connect.
 */
export function ConnectChrome({ savedId }: { savedId: string | null }) {
  const [id, setId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Only a malformed id marks the field; an app-side failure is not about what was typed.
  const [invalid, setInvalid] = useState(false);
  const [links, setLinks] = useState<BrowserLink[] | null>(null);
  const [removed, setRemoved] = useState<string | null>(null);
  const remove = (removing: string) => {
    setLinks(null);
    setRemoved(null);
    setInvalid(false);
    setError(null);
    setBusy(true);
    api
      .disconnectChrome(removing)
      .then((result) => {
        const failed = failures(result);
        if (failed) setError(failed);
        const gone = result.filter((link) => link.error === null).map((link) => link.browser);
        if (gone.length > 0) setRemoved(`Removed from ${gone.join(', ')}.`);
        else if (!failed) setRemoved('No browser had this ID.');
      })
      .catch((caught: unknown) => {
        setError(errorMessage(caught));
      })
      .finally(() => {
        setBusy(false);
      });
  };
  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    const trimmed = id.trim();
    setLinks(null);
    setRemoved(null);
    const malformed = !EXTENSION_ID.test(trimmed);
    setInvalid(malformed);
    if (malformed) {
      setError('An extension ID is 32 letters from a to p. Copy it from the extension.');
      return;
    }
    setError(null);
    setBusy(true);
    api
      .connectChrome(trimmed)
      .then((result) => {
        if (result.every((link) => link.error !== null)) {
          setError(failures(result));
          return;
        }
        setLinks(result);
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
          placeholder="32 letters, a to p"
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
          aria-invalid={invalid}
          aria-describedby={error ? 'extension-id-help extension-id-error' : 'extension-id-help'}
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
      </small>
      {savedId && (
        <p className="connect-chrome-current">
          Connected now: <code>{savedId}</code>{' '}
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={busy}
            aria-label={`Remove ${savedId}`}
            onClick={() => {
              remove(savedId);
            }}
          >
            Remove
          </Button>
        </p>
      )}
      {error && (
        <p id="extension-id-error" role="alert" className="mform-error">
          {error}
        </p>
      )}
      {links && (
        <p role="status" className="connect-chrome-done">
          Connected in{' '}
          {links
            .filter((link) => link.error === null)
            .map((link) => link.browser)
            .join(', ')}
          . Reload the extension in chrome://extensions. {backups(links)} {failures(links)}
        </p>
      )}
      {removed && (
        <p role="status" className="connect-chrome-done">
          {removed}
        </p>
      )}
    </form>
  );
}
