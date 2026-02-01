import { useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Button, Icon, Mark, Switch } from '@neuralfeed/ui';
import { api, configOf, errorMessage } from '../api';
import { ConnectChrome } from '../ConnectChrome';
import { useLive } from '../useLive';

/**
 * First run, three steps: what it is and Chrome, what to record, what to be told. Nothing is on
 * until it is turned on, except the Sunday readout; Chrome can be connected later in Settings.
 */
const STEPS = 3;

function WelcomeChrome({
  connected,
  savedId,
  onError,
}: {
  connected: boolean;
  savedId: string | null;
  onError: (e: string) => void;
}) {
  return (
    <>
      <Mark size={64} />
      <h1 className="welcome-title">See where your day on the Mac goes.</h1>
      <p className="welcome-lede">
        Apps, and sites with the Chrome extension, sorted into modes like creating, reading and
        scrolling. It all stays on this Mac.
      </p>
      <div className="welcome-card welcome-chrome">
        <span className={`welcome-link${connected ? ' is-on' : ''}`} aria-hidden="true" />
        <div className="welcome-chrome-text">
          <p className="welcome-chrome-title">
            {connected ? 'Connected to Chrome' : 'Chrome extension'}
          </p>
          <p className="welcome-note">
            {connected
              ? 'Chrome time comes from the extension and is never counted twice.'
              : 'Optional. Only the extension can tell a feed from an article. You can add it later in Settings.'}
          </p>
        </div>
        {connected ? (
          <span className="welcome-status is-ok">
            <Icon name="check" size={14} /> Connected
          </span>
        ) : (
          <Button
            size="sm"
            variant="secondary"
            icon="external"
            onClick={() => {
              api.openExtensionHelp().catch((caught: unknown) => {
                onError(errorMessage(caught));
              });
            }}
          >
            Add to Chrome
          </Button>
        )}
        {!connected && <ConnectChrome savedId={savedId} />}
      </div>
    </>
  );
}

export function Welcome() {
  const [step, setStep] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const settings = useLive(api.getSettings).value;
  const config = useLive(api.browserConfig).value ?? null;
  const run = (command: () => Promise<unknown>) => {
    setError(null);
    command().catch((caught: unknown) => {
      setError(errorMessage(caught));
    });
  };
  const recording = settings?.recordApps === true;
  const blocked = step === 2 && !recording;
  const finish = () => {
    run(async () => {
      await api.updatePreferences({ onboarded: true });
      await api.openWindow('today');
      await getCurrentWindow().close();
    });
  };
  const shared = config?.settings;
  const setShared = (patch: { weeklyReadout?: boolean; wrapUpAt?: string | null }) => {
    if (!config) return;
    const base = configOf(config);
    run(() => api.setBrowserConfig({ ...base, settings: { ...base.settings, ...patch } }));
  };
  return (
    <div className="macwin-welcome">
      <div className="welcome-top" data-tauri-drag-region />
      <main className={`welcome-body welcome-step-${String(step)}`}>
        {step === 1 && (
          <WelcomeChrome
            connected={settings?.extensionSeenAt != null}
            savedId={settings?.extensionId ?? null}
            onError={setError}
          />
        )}
        {step === 2 && settings && (
          <>
            <h1 className="welcome-title">What should it record?</h1>
            <p className="welcome-lede">
              Nothing is on yet. Once something is, it runs on its own; there is no timer.
            </p>
            <div className="welcome-card welcome-switches">
              <Switch
                checked={settings.recordApps}
                onChange={(on) => {
                  run(() => api.updatePreferences({ recordApps: on }));
                }}
                label="Which app is in front"
                description="The app name and minutes, never window titles or contents. Needs no Accessibility or Screen Recording permission."
              />
              <Switch
                checked={settings.launchAtLogin}
                onChange={(on) => {
                  run(() => api.setLaunchAtLogin(on));
                }}
                label="Open at login"
                description="Lives in the menu bar, not the Dock."
              />
            </div>
            <p className="welcome-section">Feeds in Chrome</p>
            <p className="welcome-note">
              Feeds are switched on in the extension, which asks Chrome for each site.
            </p>
          </>
        )}
        {step === 3 && (
          <>
            <h1 className="welcome-title">What should it tell you?</h1>
            <p className="welcome-lede">
              Only the Sunday readout is on. Nothing is ever sent for a missed day.
            </p>
            <div className="welcome-card welcome-switches">
              <Switch
                checked={shared?.weeklyReadout ?? true}
                disabled={!config}
                onChange={(on) => {
                  setShared({ weeklyReadout: on });
                }}
                label="Sunday readout"
                description="Your week, with one goal you could try."
              />
              <Switch
                checked={typeof shared?.wrapUpAt === 'string'}
                disabled={!config}
                onChange={(on) => {
                  setShared({ wrapUpAt: on ? '21:00' : null });
                }}
                label="Evening wrap-up at 21:00"
                description="Today in one line."
              />
            </div>
            <p className="welcome-note">
              {config
                ? 'macOS asks once to allow notifications from NeuralFeed.'
                : 'Readouts come with the Chrome extension; set them in Settings once it is connected.'}
            </p>
          </>
        )}
        {error && (
          <p role="alert" className="welcome-why">
            {error}
          </p>
        )}
      </main>
      <ol className="welcome-dots" aria-label={`Step ${String(step)} of ${String(STEPS)}`}>
        {Array.from({ length: STEPS }, (_, i) => (
          <li key={i} className={i + 1 <= step ? 'is-done' : undefined} />
        ))}
      </ol>
      <div className="welcome-actions">
        {step > 1 ? (
          <Button
            variant="quiet"
            onClick={() => {
              setStep(step - 1);
            }}
          >
            Back
          </Button>
        ) : (
          <span />
        )}
        <span className="welcome-continue">
          {blocked && (
            <span id="welcome-why" className="welcome-why">
              Turn on one thing to record
            </span>
          )}
          <Button
            variant="primary"
            disabled={blocked}
            aria-describedby={blocked ? 'welcome-why' : undefined}
            onClick={() => {
              if (step < STEPS) setStep(step + 1);
              else finish();
            }}
          >
            {step < STEPS ? 'Continue' : 'Open Today'}
          </Button>
        </span>
      </div>
    </div>
  );
}
