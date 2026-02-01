import { useEffect, useState, type ReactNode } from 'react';
import { Button, Dialog, Icon, Switch, type IconName } from '@neuralfeed/ui';
import { api, configOf, errorMessage, type BrowserConfig, type SharedSettings } from '../api';
import { chromeLink } from '../ChromeStatus';
import { ConnectChrome } from '../ConnectChrome';
import { useLive } from '../useLive';

/**
 * Settings as macOS draws it (D44): its own window, opened with Command-comma, a toolbar of panes
 * and grouped forms with the label on the left and the control on the right.
 */
const PANES = [
  { id: 'general', label: 'General', icon: 'settings' },
  { id: 'tracking', label: 'Tracking', icon: 'platforms' },
  { id: 'notifications', label: 'Notifications', icon: 'bell' },
  { id: 'chrome', label: 'Chrome', icon: 'external' },
  { id: 'data', label: 'Data', icon: 'lock' },
] as const satisfies readonly { id: string; label: string; icon: IconName }[];
type PaneId = (typeof PANES)[number]['id'];

/** The pane a `#chrome` style hash names, as the app opens Settings on one. */
export const paneOf = (hash: string): PaneId | undefined =>
  PANES.find((p) => `#${p.id}` === hash)?.id;

const BEDTIMES = [21 * 60, 22 * 60, 22 * 60 + 30, 23 * 60, 23 * 60 + 30, 0, 60];
const hhmm = (minute: number) =>
  `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

function Group({
  title,
  foot,
  children,
}: {
  title?: string;
  foot?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="mform">
      {title && <h2 className="mform-title">{title}</h2>}
      <div className="mform-group">{children}</div>
      {foot && <p className="mform-foot">{foot}</p>}
    </section>
  );
}

function Row({ label, note, children }: { label: string; note?: string; children: ReactNode }) {
  return (
    <div className="mform-row">
      <span className="mform-label">
        {label}
        {note && <small>{note}</small>}
      </span>
      <span className="mform-control">{children}</span>
    </div>
  );
}

function Toggle(props: {
  label: string;
  note?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <div className="mform-row">
      <Switch
        label={props.label}
        description={props.note}
        checked={props.checked}
        disabled={props.disabled}
        onChange={props.onChange}
      />
    </div>
  );
}

/** Runs a command; its error shows at the top of the pane. */
function useRun() {
  const [error, setError] = useState<string | null>(null);
  const run = (command: () => Promise<unknown>) => {
    setError(null);
    command().catch((caught: unknown) => {
      setError(errorMessage(caught));
    });
  };
  return { error, run };
}

/** The shared settings, written as the next config revision; null until Chrome has connected. */
function useShared() {
  const config = useLive(api.browserConfig);
  const current = config.value ?? null;
  const update = (patch: Partial<SharedSettings>) => {
    if (!current) return Promise.resolve();
    const base = configOf(current);
    const next: BrowserConfig = { ...base, settings: { ...base.settings, ...patch } };
    return api.setBrowserConfig(next);
  };
  return { shared: current?.settings ?? null, update };
}

const NEEDS_CHROME = 'Set once the Chrome extension has connected; it keeps these.';

function General({ run }: { run: ReturnType<typeof useRun>['run'] }) {
  const settings = useLive(api.getSettings).value;
  const { shared, update } = useShared();
  if (!settings) return null;
  const bedtime = shared?.bedtimeMinute ?? 23 * 60;
  return (
    <>
      <Group>
        <Toggle
          label="Open at login"
          note="NeuralFeed lives in the menu bar, not the Dock."
          checked={settings.launchAtLogin}
          onChange={(on) => {
            run(() => api.setLaunchAtLogin(on));
          }}
        />
        <Toggle
          label="Show today’s ring in the menu bar"
          checked={settings.menuBarRing}
          onChange={(on) => {
            run(() => api.updatePreferences({ menuBarRing: on }));
          }}
        />
      </Group>
      <Group
        title="Your day"
        foot={
          shared
            ? 'Minutes after midnight count toward the day before, until the day rolls over.'
            : NEEDS_CHROME
        }
      >
        <Row label="Day rolls over at">
          <select className="mform-select" aria-label="Day rolls over at" disabled value="04:00">
            <option>04:00</option>
          </select>
        </Row>
        <Row label="Bedtime">
          <select
            className="mform-select"
            aria-label="Bedtime"
            disabled={!shared}
            value={bedtime}
            onChange={(e) => {
              run(() => update({ bedtimeMinute: Number(e.target.value) }));
            }}
          >
            {(BEDTIMES.includes(bedtime) ? BEDTIMES : [...BEDTIMES, bedtime]).map((m) => (
              <option key={m} value={m}>
                {hhmm(m)}
              </option>
            ))}
          </select>
        </Row>
        <Row label="Week starts on">
          <select className="mform-select" aria-label="Week starts on" disabled value="Monday">
            <option>Monday</option>
          </select>
        </Row>
      </Group>
    </>
  );
}

function Tracking({ run }: { run: ReturnType<typeof useRun>['run'] }) {
  const settings = useLive(api.getSettings).value;
  const { shared, update } = useShared();
  if (!settings) return null;
  const domains = shared?.excludedDomains ?? [];
  return (
    <>
      <Group
        title="This Mac"
        foot="The app name and minutes only. Never window titles, documents or what is on screen."
      >
        <Toggle
          label="Record which app is in front"
          checked={settings.recordApps}
          onChange={(on) => {
            run(() => api.updatePreferences({ recordApps: on }));
          }}
        />
        <Row label="Permissions needed" note="No Accessibility or Screen Recording access.">
          <span className="mform-value">None</span>
        </Row>
      </Group>
      <Group title="Never tracked" foot="Nothing is recorded for these, not even the time.">
        <Row label="Banking, health and adult sites">
          <span className="mform-value">Always</span>
        </Row>
        {domains.map((domain) => (
          <Row key={domain} label={domain}>
            <Button
              size="sm"
              variant="quiet"
              aria-label={`Track ${domain} again`}
              onClick={() => {
                run(() => update({ excludedDomains: domains.filter((d) => d !== domain) }));
              }}
            >
              Remove
            </Button>
          </Row>
        ))}
      </Group>
    </>
  );
}

function Notifications({ run }: { run: ReturnType<typeof useRun>['run'] }) {
  const { shared, update } = useShared();
  return (
    <Group title="Readouts" foot={shared ? 'Nothing is sent for a missed day.' : NEEDS_CHROME}>
      <Toggle
        label="Evening wrap-up"
        note="Today in one line, at 21:00."
        disabled={!shared}
        checked={typeof shared?.wrapUpAt === 'string'}
        onChange={(on) => {
          run(() => update({ wrapUpAt: on ? '21:00' : null }));
        }}
      />
      <Toggle
        label="Sunday readout"
        note="Your week, with one goal you could try."
        disabled={!shared}
        checked={shared?.weeklyReadout ?? true}
        onChange={(on) => {
          run(() => update({ weeklyReadout: on }));
        }}
      />
    </Group>
  );
}

function Chrome({ run }: { run: ReturnType<typeof useRun>['run'] }) {
  const settings = useLive(api.getSettings).value;
  const [now] = useState(Date.now);
  if (!settings) return null;
  const seen = settings.extensionSeenAt;
  const link = chromeLink(seen, now);
  return (
    <>
      <Group
        title="Chrome"
        foot="The extension hands this app minutes per site and mode, and your feed sessions. Chrome time is never counted twice."
      >
        <Row label="Chrome extension" note={`${link.text}. ${link.detail}`}>
          {seen === null ? (
            <Button
              size="sm"
              variant="secondary"
              icon="external"
              onClick={() => {
                run(api.openExtensionHelp);
              }}
            >
              Get the extension
            </Button>
          ) : (
            <Icon name="check" />
          )}
        </Row>
      </Group>
      <Group
        title="Connect an extension"
        foot="Chrome, Chrome Beta, Chrome Canary, Chromium, Brave and Edge each get the link when installed. Every ID you connect stays allowed."
      >
        <div className="mform-row">
          <ConnectChrome savedId={settings.extensionId} />
        </div>
      </Group>
    </>
  );
}

function Data({ run }: { run: ReturnType<typeof useRun>['run'] }) {
  const [confirming, setConfirming] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [deleted, setDeleted] = useState(false);
  return (
    <>
      <Group
        title="Stored on this Mac"
        foot={
          saved
            ? `Saved to ${saved}.`
            : 'NeuralFeed makes no network requests. There is no account.'
        }
      >
        <Row label="Export your data" note="A JSON file of days, sites, modes and app spans.">
          <Button
            size="sm"
            variant="secondary"
            icon="download"
            onClick={() => {
              run(async () => {
                setSaved(await api.exportData());
              });
            }}
          >
            Export…
          </Button>
        </Row>
      </Group>
      <Group
        foot={deleted ? 'Deleted. Chrome deletes its copy the next time it connects.' : undefined}
      >
        <Row
          label="Delete everything"
          note="Removes all history from this Mac, and from Chrome when it next connects. It cannot be undone."
        >
          <Button
            size="sm"
            variant="secondary"
            className="is-danger"
            onClick={() => {
              setConfirming(true);
            }}
          >
            Delete…
          </Button>
        </Row>
      </Group>
      <Dialog
        open={confirming}
        onClose={() => {
          setConfirming(false);
        }}
        title="Delete everything?"
        description="All recorded time on this Mac goes now, and Chrome's copy goes the next time the extension connects. Settings stay. This cannot be undone."
        actions={
          <>
            <Button
              variant="quiet"
              onClick={() => {
                setConfirming(false);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                setConfirming(false);
                run(async () => {
                  await api.deleteEverything();
                  setDeleted(true);
                });
              }}
            >
              Delete everything
            </Button>
          </>
        }
      />
    </>
  );
}

const VIEWS: Readonly<
  Record<PaneId, (props: { run: ReturnType<typeof useRun>['run'] }) => ReactNode>
> = {
  general: General,
  tracking: Tracking,
  notifications: Notifications,
  chrome: Chrome,
  data: Data,
};

export function Settings({ initial = 'general' }: { initial?: PaneId }) {
  const [pane, setPane] = useState<PaneId>(initial);
  // The app opens a pane by setting the hash, also when Settings is already open.
  useEffect(() => {
    const follow = () => {
      const next = paneOf(window.location.hash);
      if (next) setPane(next);
    };
    window.addEventListener('hashchange', follow);
    return () => {
      window.removeEventListener('hashchange', follow);
    };
  }, []);
  const { error, run } = useRun();
  const current = PANES.find((p) => p.id === pane) ?? PANES[0];
  const View = VIEWS[current.id];
  return (
    <div className="macsettings">
      <header className="macsettings-toolbar" data-tauri-drag-region>
        <h1 className="macsettings-title" data-tauri-drag-region>
          {current.label}
        </h1>
        <nav aria-label="Settings panes">
          <ul className="macsettings-panes">
            {PANES.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className="macsettings-pane"
                  aria-current={p.id === current.id ? 'page' : undefined}
                  onClick={() => {
                    setPane(p.id);
                  }}
                >
                  <Icon name={p.icon} size={20} />
                  {p.label}
                </button>
              </li>
            ))}
          </ul>
        </nav>
      </header>
      <main className="macsettings-body">
        {error && (
          <p role="alert" className="mform-error">
            {error}
          </p>
        )}
        <View run={run} />
      </main>
    </div>
  );
}
