import { useState, type ReactNode } from 'react';
import { href } from '../router';
import { Icon, type IconName } from '../icons';
import { Button, Switch } from '../ui';
import { AppTile } from '../logos';
import { PlatformToggles } from '../screens/Feeds';
import { MacDesktop } from './Mac';

/**
 * Settings as macOS draws it (D44): its own window, opened with Command-comma, a toolbar of panes
 * and grouped forms with the label on the left and the control on the right.
 */
const PANES: { id: string; label: string; icon: IconName }[] = [
  { id: 'general', label: 'General', icon: 'settings' },
  { id: 'tracking', label: 'Tracking', icon: 'platforms' },
  { id: 'feeds', label: 'Feeds', icon: 'feeds' },
  { id: 'notifications', label: 'Notifications', icon: 'bell' },
  { id: 'privacy', label: 'Privacy', icon: 'lock' },
];

export function MacSettings({ pane }: { pane: string }) {
  const current = PANES.find((p) => p.id === pane) ?? PANES[0]!;
  return (
    <MacDesktop>
      <div className="macsettings" role="dialog" aria-labelledby="macsettings-title">
        <header className="macsettings-toolbar">
          <span className="traffic" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
          <h1 id="macsettings-title" className="macsettings-title">
            {current.label}
          </h1>
          <nav aria-label="Settings panes">
            <ul className="macsettings-panes">
              {PANES.map((p) => (
                <li key={p.id}>
                  <a className="macsettings-pane" href={href('/mac/settings/' + p.id)} aria-current={p.id === current.id ? 'page' : undefined}>
                    <Icon name={p.icon} size={20} />
                    {p.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </header>
        <div className="macsettings-body">{PANE_VIEWS[current.id]?.()}</div>
      </div>
    </MacDesktop>
  );
}

function Group({ title, foot, children }: { title?: string; foot?: ReactNode; children: ReactNode }) {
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

function Toggle({ label, note, on = true }: { label: string; note?: string; on?: boolean }) {
  const [checked, setChecked] = useState(on);
  return (
    <div className="mform-row">
      <Switch label={label} description={note} checked={checked} onChange={setChecked} />
    </div>
  );
}

function Choice({ label, value, options }: { label: string; value: string; options: string[] }) {
  return (
    <Row label={label}>
      <select className="mform-select" defaultValue={value} aria-label={label}>
        {options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    </Row>
  );
}

const PANE_VIEWS: Record<string, () => ReactNode> = {
  general: () => (
    <>
      <Group>
        <Toggle label="Open at login" note="NeuralFeed lives in the menu bar, not the Dock." />
        <Toggle label="Show today’s ring in the menu bar" />
      </Group>
      <Group title="Your day" foot="Minutes after midnight count toward the day before, until the day rolls over.">
        <Choice label="Day rolls over at" value="04:00" options={['03:00', '04:00', '05:00', '06:00']} />
        <Choice label="Bedtime" value="23:00" options={['22:00', '22:30', '23:00', '23:30', '00:00']} />
        <Choice label="Week starts on" value="Monday" options={['Monday', 'Sunday']} />
      </Group>
    </>
  ),
  tracking: () => (
    <>
      <Group title="This Mac" foot="The app name and minutes only. Never window titles, documents or what is on screen.">
        <Toggle label="Record which app is in front" />
        <Row label="Permissions needed" note="No Accessibility or Screen Recording access.">
          <span className="mform-value">None</span>
        </Row>
      </Group>
      <Group title="Chrome" foot="The extension hands this app minutes per site and mode. Chrome time is never counted twice.">
        <Row label="Personal profile" note="Connected · extension 3.0">
          <AppTile id="googlechrome" name="Chrome" size={24} />
        </Row>
        <Row label="Another profile" note="Add the extension there; each profile connects on its own.">
          <Button size="sm" variant="secondary">
            Open the Web Store
          </Button>
        </Row>
      </Group>
      <Group title="Never tracked" foot="Nothing is recorded for these, not even the time.">
        <Row label="Banking, health and adult sites">
          <span className="mform-value">Always</span>
        </Row>
        <Row label="workday.com" note="Added Dec 2">
          <Button size="sm" variant="quiet">
            Remove
          </Button>
        </Row>
      </Group>
    </>
  ),
  feeds: () => (
    <Group title="Feeds" foot="Read in Chrome by the extension, after you turn a feed on there.">
      <PlatformToggles compact />
    </Group>
  ),
  notifications: () => (
    <>
      <Group title="Readouts">
        <Toggle label="Evening wrap-up" note="Today in one line, at 21:00." />
        <Toggle label="Sunday readout" note="Your week, with one goal you could try." />
        <Toggle label="When a goal is met" />
      </Group>
      <Group foot="Reminders and focus-timer alerts are set on the Limits page. Nothing is sent for a missed day.">
        <Toggle label="Focus timer ended" />
      </Group>
    </>
  ),
  privacy: () => (
    <>
      <Group title="Stored on this Mac" foot="NeuralFeed makes no network requests. There is no account.">
        <Row label="History kept" note="Older days are deleted automatically.">
          <select className="mform-select" defaultValue="1 year" aria-label="History kept">
            <option>3 months</option>
            <option>1 year</option>
            <option>Forever</option>
          </select>
        </Row>
        <Row label="Export your data" note="A JSON file of days, sites and modes.">
          <Button size="sm" variant="secondary" icon="download">
            Export…
          </Button>
        </Row>
      </Group>
      <Group>
        <Row label="Delete everything" note="Removes all history from this Mac. It cannot be undone.">
          <Button size="sm" variant="secondary" className="is-danger">
            Delete…
          </Button>
        </Row>
      </Group>
    </>
  ),
};
