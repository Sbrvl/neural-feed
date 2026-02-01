import { useEffect, useMemo, useState } from 'react';
import { api, errorMessage, type AppInfo, type SettingsView } from './api';
import { isExtensionId } from './format';
import { Icon } from './icons';

const SUGGESTIONS = 6;

export function Settings({ onError }: { onError: (message: string | null) => void }) {
  const [settings, setSettings] = useState<SettingsView | null>(null);
  const [apps, setApps] = useState<AppInfo[]>([]);
  const [extensionId, setExtensionId] = useState('');
  const [manifestPath, setManifestPath] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  useEffect(() => {
    Promise.all([api.getSettings(), api.listApps()]).then(
      ([loaded, listed]) => {
        setSettings(loaded);
        setExtensionId(loaded.extensionId ?? '');
        setApps(listed.filter((app) => app.class === 'track'));
      },
      (caught: unknown) => {
        onError(errorMessage(caught));
      },
    );
  }, [onError]);

  const names = useMemo(
    () => new Map(apps.map((app) => [app.bundleId.toLowerCase(), app.name])),
    [apps],
  );

  if (settings === null) return <div className="panel-body" aria-busy="true" />;

  const excluded = new Set(settings.excludedApps.map((id) => id.toLowerCase()));
  const needle = query.trim().toLowerCase();
  const suggestions =
    needle === ''
      ? []
      : apps
          .filter(
            (app) =>
              !excluded.has(app.bundleId.toLowerCase()) &&
              (app.name.toLowerCase().includes(needle) ||
                app.bundleId.toLowerCase().includes(needle)),
          )
          .slice(0, SUGGESTIONS);

  const save = (change: Partial<SettingsView>, action: Promise<unknown>) => {
    action.then(
      () => {
        setSettings({ ...settings, ...change });
        onError(null);
      },
      (caught: unknown) => {
        onError(errorMessage(caught));
      },
    );
  };

  const setExcluded = (next: string[]) => {
    save({ excludedApps: next }, api.setExcludedApps(next));
  };

  const connect = () => {
    api.connectChrome(extensionId.trim()).then(
      (path) => {
        setManifestPath(path);
        setSettings({ ...settings, extensionId: extensionId.trim() });
        onError(null);
      },
      (caught: unknown) => {
        onError(errorMessage(caught));
      },
    );
  };

  return (
    <div className="panel-body settings view-enter">
      <section className="setting-group" aria-labelledby="chrome-title">
        <h2 id="chrome-title" className="group-title">
          Connect to Chrome
        </h2>
        <p className="group-sub">
          {settings.extensionId === null
            ? 'Lets the NeuralFeed extension collect app time into your day view. Copy its id from chrome://extensions.'
            : 'Connected. Time recorded while Chrome is closed is sent when it opens again.'}
        </p>
        <form
          className="connect"
          onSubmit={(event) => {
            event.preventDefault();
            connect();
          }}
        >
          <label className="visually-hidden" htmlFor="extension-id">
            Extension id
          </label>
          <input
            id="extension-id"
            className="input mono"
            value={extensionId}
            placeholder="Extension id, 32 letters"
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => {
              setExtensionId(event.target.value);
            }}
          />
          <button
            type="submit"
            className="btn btn-secondary"
            disabled={!isExtensionId(extensionId)}
          >
            <Icon name={settings.extensionId === null ? 'link' : 'check'} />
            {settings.extensionId === null ? 'Connect' : 'Reconnect'}
          </button>
        </form>
        {manifestPath !== null && (
          <p className="fine" role="status">
            Chrome will find the companion at <span className="mono">{manifestPath}</span>
          </p>
        )}
      </section>

      <section className="setting-group">
        <div className="setting-row">
          <div>
            <h2 id="login-title" className="group-title">
              Start at login
            </h2>
            <p className="group-sub">So time outside Chrome is never missed.</p>
          </div>
          <button
            type="button"
            role="switch"
            className="switch"
            aria-checked={settings.launchAtLogin}
            aria-labelledby="login-title"
            onClick={() => {
              const enabled = !settings.launchAtLogin;
              save({ launchAtLogin: enabled }, api.setLaunchAtLogin(enabled));
            }}
          >
            <span className="switch-thumb" />
          </button>
        </div>
      </section>

      <section className="setting-group" aria-labelledby="excluded-title">
        <h2 id="excluded-title" className="group-title">
          Excluded apps
        </h2>
        <p className="group-sub">Nothing is recorded while these are in front.</p>
        {settings.excludedApps.length > 0 && (
          <ul className="chips">
            {settings.excludedApps.map((id) => (
              <li key={id} className="chip">
                <span title={id}>{names.get(id.toLowerCase()) ?? id}</span>
                <button
                  type="button"
                  className="chip-remove"
                  aria-label={`Stop excluding ${names.get(id.toLowerCase()) ?? id}`}
                  onClick={() => {
                    setExcluded(settings.excludedApps.filter((other) => other !== id));
                  }}
                >
                  <Icon name="close" size={12} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <form
          className="exclude"
          onSubmit={(event) => {
            event.preventDefault();
            const pick = suggestions[0]?.bundleId ?? query.trim();
            if (pick !== '' && !excluded.has(pick.toLowerCase())) {
              setExcluded([...settings.excludedApps, pick]);
              setQuery('');
            }
          }}
        >
          <label className="visually-hidden" htmlFor="exclude-query">
            Find an app to exclude
          </label>
          <input
            id="exclude-query"
            className="input"
            value={query}
            placeholder="Find an app, or type a bundle id"
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => {
              setQuery(event.target.value);
            }}
          />
          {suggestions.length > 0 && (
            <ul className="suggestions" aria-label="Matching apps">
              {suggestions.map((app) => (
                <li key={app.bundleId}>
                  <button
                    type="button"
                    className="suggestion"
                    onClick={() => {
                      setExcluded([...settings.excludedApps, app.bundleId]);
                      setQuery('');
                    }}
                  >
                    <Icon name="plus" size={12} />
                    <span>{app.name}</span>
                    <span className="mono muted suggestion-id">{app.bundleId}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </form>
      </section>

      <section className="setting-group privacy" aria-label="What is kept">
        <dl>
          <dt>Kept</dt>
          <dd>The kind of app in front and for how long, for 30 days on this Mac.</dd>
          <dt>Never kept</dt>
          <dd>
            App names in your history, window titles, file names, screen contents, keystrokes.
          </dd>
        </dl>
      </section>

      <footer className="settings-foot">
        <button
          type="button"
          className="btn btn-quiet"
          onClick={() => {
            api.quit().catch((caught: unknown) => {
              onError(errorMessage(caught));
            });
          }}
        >
          Quit NeuralFeed
        </button>
        <span className="mono muted">v0.1.0</span>
      </footer>
    </div>
  );
}
