import { useEffect, useState } from 'react';
import { api, errorMessage, type SettingsView } from './api';
import { AppPicker } from './AppPicker';
import { isExtensionId } from './format';
import { Icon } from './icons';

/** Settings, shared by the tray panel and the app window. */
export function Settings({ onError }: { onError: (message: string | null) => void }) {
  const [settings, setSettings] = useState<SettingsView | null>(null);
  const [extensionId, setExtensionId] = useState('');
  const [manifestPath, setManifestPath] = useState<string | null>(null);

  useEffect(() => {
    api.getSettings().then(
      (loaded) => {
        setSettings(loaded);
        setExtensionId(loaded.extensionId ?? '');
      },
      (caught: unknown) => {
        onError(errorMessage(caught));
      },
    );
  }, [onError]);

  if (settings === null) return <div aria-busy="true" />;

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

  const connect = () => {
    const id = extensionId.trim();
    api.connectChrome(id).then(
      (path) => {
        setManifestPath(path);
        setSettings({ ...settings, extensionId: id });
        onError(null);
      },
      (caught: unknown) => {
        onError(errorMessage(caught));
      },
    );
  };

  return (
    <div className="settings view-enter">
      <section className="setting-group" aria-labelledby="chrome-title">
        <h2 id="chrome-title" className="group-title">
          Connect to Chrome
        </h2>
        <p className="group-sub">
          {settings.extensionId === null
            ? 'Brings browser time from the NeuralFeed extension into this app. Copy its id from chrome://extensions.'
            : 'Connected. Time recorded while Chrome is closed is sent when it opens again.'}
        </p>
        <form
          className="connect"
          onSubmit={(event) => {
            event.preventDefault();
            connect();
          }}
        >
          <input
            className="input mono"
            value={extensionId}
            aria-label="Extension id"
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
            Chrome will find the app through <span className="mono">{manifestPath}</span>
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
        <AppPicker
          label="Find an app to exclude"
          value={settings.excludedApps}
          onError={onError}
          onChange={(next) => {
            save({ excludedApps: next }, api.setExcludedApps(next));
          }}
        />
      </section>

      <section className="setting-group privacy" aria-label="What is kept">
        <dl>
          <dt>Kept</dt>
          <dd>The kind of app in front and for how long, for 30 days on this Mac.</dd>
          <dt>Never kept</dt>
          <dd>Window titles, file names, screen contents or keystrokes.</dd>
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
