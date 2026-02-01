import { useEffect, useState, type ReactNode } from 'react';
import { evaluateGoal, type Goal } from '@neuralfeed/core/goals';
import { PLATFORMS, type Platform } from '@neuralfeed/core/constants';
import { PLATFORM_LABELS } from '@neuralfeed/core/labels';
import {
  Badge,
  Button,
  Dialog,
  Icon,
  MODE_INFO,
  MODES,
  Notice,
  Segmented,
  Switch,
  useData,
  useToast,
  type Mode,
} from '@neuralfeed/ui';
import { GoalMeter, goalLabel } from '@neuralfeed/ui/charts';
import { PageHeader, localTime } from '@neuralfeed/ui/dashboard';
import { trackingSettings, WHOLE_BROWSER_ORIGIN } from '../../background/tracking-item';
import { desktopConnected, desktopLastSyncAt } from '../../bridge/status';
import { sendMessage } from '../../protocol';
import { goalsItem, nudgeSettingsItem, remindersItem } from '../../nudges/items';
import type { NudgeSettings, Reminder } from '../../nudges/schema';
import { exportCsv, exportJson } from './export';
import { GOAL_KINDS_TEXT } from './goal-text';
import { PlatformToggles } from './PlatformToggles';
import { useNow, useRuleDomainCheck, useStored } from './useStored';
import {
  removeGoal,
  removeReminder,
  saveGoal,
  saveReminder,
  saveTrackingSettings,
  setGoalNudges,
  setNotificationPrivacy,
  setWeeklyReadout,
  setWrapUpTime,
} from './writes';

const SECTIONS = [
  ['scope', 'What to track'],
  ['goals', 'Goals'],
  ['notifications', 'Notifications'],
  ['reminders', 'Reminders'],
  ['bedtime', 'Bedtime'],
  ['privacy', 'Privacy and data'],
] as const;

const WRAP_UP_TIMES = ['19:00', '20:00', '21:00', '22:00'];
/** Bedtimes offered, as local minutes of the day. */
const BEDTIMES = [1290, 1320, 1350, 1380, 1410, 0, 30, 60];

function Group({
  id,
  title,
  sub,
  children,
}: {
  id: string;
  title: string;
  sub?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="group" aria-labelledby={`${id}-title`}>
      <div className="group-head">
        <h2 id={`${id}-title`} className="group-title">
          {title}
        </h2>
        {sub && <p className="group-sub">{sub}</p>}
      </div>
      <div className="group-body">{children}</div>
    </section>
  );
}

export default function Settings() {
  const toast = useToast();
  const tracking = useStored(trackingSettings, null);
  const nudges = useStored(nudgeSettingsItem, null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteText, setDeleteText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteFailed, setDeleteFailed] = useState(false);
  const now = useNow();
  if (!tracking || !nudges) return null;
  const paused = tracking.pausedUntil !== null && tracking.pausedUntil > now;
  const update = (change: Partial<typeof tracking>) => saveTrackingSettings(change);
  const chooseScope = async (scope: 'feeds' | 'browser') => {
    if (scope === 'browser') {
      // Chrome asks once for every site; declining keeps Feeds only.
      const granted = await browser.permissions.request({ origins: [WHOLE_BROWSER_ORIGIN] });
      if (!granted) {
        toast({ text: 'Still feeds only: Chrome access to all sites wasn’t given.' });
        return;
      }
    }
    await update({ scope });
  };
  const saveExport = async (make: () => Promise<string>) => {
    try {
      toast({ text: `Saved ${await make()}` });
    } catch (error) {
      console.error('NeuralFeed could not export its data', error);
      toast({ text: 'The export couldn’t be made. Nothing was saved; try again.' });
    }
  };
  const deleteEverything = async () => {
    setDeleting(true);
    setDeleteFailed(false);
    try {
      const { desktop } = await sendMessage('deleteEverything', undefined);
      setConfirmDelete(false);
      setDeleteText('');
      toast({
        text:
          desktop === 'queued'
            ? 'Everything here was deleted. Your Mac app will be cleared the next time it connects.'
            : 'Everything was deleted',
      });
    } catch (error) {
      console.error('NeuralFeed could not delete everything', error);
      setDeleteFailed(true);
    } finally {
      setDeleting(false);
    }
  };
  return (
    <div className="page page-settings">
      <PageHeader
        title="Settings"
        sub="Everything here stays on this device. NeuralFeed makes no network requests."
      />
      <div className="settings">
        <nav className="settings-nav" aria-label="Settings sections">
          <ul>
            {SECTIONS.map(([id, label]) => (
              <li key={id}>
                <a
                  href="#/settings"
                  onClick={(e) => {
                    e.preventDefault();
                    document.getElementById(id)?.scrollIntoView({ block: 'start' });
                  }}
                >
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="settings-body">
          <Group id="scope" title="What to track" sub="You can change this at any time.">
            <div className="scope-cards" role="radiogroup" aria-label="Tracking scope">
              <ScopeCard
                checked={tracking.scope === 'browser'}
                onSelect={() => void chooseScope('browser')}
                title="Whole browser"
                body="Every site, so the day view is complete. Chrome asks once for access to all sites."
              />
              <ScopeCard
                checked={tracking.scope === 'feeds'}
                onSelect={() => void chooseScope('feeds')}
                title="Feeds only"
                body="The 6 feeds you turn on below. Each asks Chrome for access to its own site."
              />
            </div>
            <p className="field-hint">
              <Icon name="lock" size={14} /> Stored per site: the domain, its category and minutes
              in each mode. Never addresses, page titles, text or what you type.
            </p>
            <h3 className="group-subtitle">Feeds</h3>
            <PlatformToggles compact />
            <CompanionCard />
          </Group>

          <Group
            id="goals"
            title="Goals"
            sub="Crossing a goal asks; it never blocks. A site with a daily limit has its nudge step there, in Limits, instead of a goal."
          >
            <Goals />
          </Group>

          <Group
            id="notifications"
            title="Notifications"
            sub="Each is one line about what happened. None is on unless you turn it on, except the Sunday readout."
          >
            <Notifications settings={nudges} />
          </Group>

          <Group
            id="reminders"
            title="Reminders"
            sub="Your own words, at a time, every so often, or when something happens. At most one every 10 minutes."
          >
            <Reminders />
          </Group>

          <Group
            id="bedtime"
            title="Bedtime"
            sub="Time on screen after this counts as after bedtime."
          >
            <div className="field-row">
              <label htmlFor="bedtime-input" className="field-label">
                Bedtime
              </label>
              <select
                id="bedtime-input"
                className="input select clock"
                value={tracking.bedtimeMinute}
                onChange={(e) => void update({ bedtimeMinute: Number(e.target.value) })}
              >
                {BEDTIMES.map((m) => (
                  <option key={m} value={m}>
                    {localTime(m)}
                  </option>
                ))}
              </select>
            </div>
            <p className="field-hint">
              Days roll over at 04:00, so a late session counts towards the day it started.
            </p>
          </Group>

          <Group id="privacy" title="Privacy and data">
            <dl className="stored">
              <div>
                <dt>Kept</dt>
                <dd>
                  Domain, category and minutes per mode; for feeds, the format, source, topic and
                  creator handle of each post.
                </dd>
              </div>
              <div>
                <dt>Never kept</dt>
                <dd>
                  Addresses, page titles, post or page text, images, comments, or anything you type.
                </dd>
              </div>
              <div>
                <dt>Sent anywhere</dt>
                <dd>Nothing. There is no account and no server.</dd>
              </div>
            </dl>
            <p className="field-hint">
              Detailed records are kept for 30 days. After that only daily totals stay, so weeks can
              still be compared.
            </p>
            <div className="button-row">
              <Button
                icon="download"
                onClick={() => {
                  void saveExport(exportJson);
                }}
              >
                Export JSON
              </Button>
              <Button
                icon="download"
                onClick={() => {
                  void saveExport(exportCsv);
                }}
              >
                Export CSV
              </Button>
              <Button
                icon={paused ? 'play' : 'pause'}
                onClick={() => void update({ pausedUntil: paused ? null : Date.now() + 3_600_000 })}
              >
                {paused ? 'Resume tracking' : 'Pause for 1 hour'}
              </Button>
            </div>
            {paused && tracking.pausedUntil !== null && (
              <Notice
                title={`Paused until ${new Date(tracking.pausedUntil).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`}
              >
                Nothing is recorded until then. You can resume at any time.
              </Notice>
            )}
            <div className="danger-zone">
              <div>
                <p className="row-card-title">Delete everything</p>
                <p className="row-card-sub">
                  Removes every record, rule and setting here, and what this browser sent your Mac
                  app. It can’t be undone.
                </p>
              </div>
              <Button
                variant="danger"
                icon="trash"
                onClick={() => {
                  setConfirmDelete(true);
                }}
              >
                Delete everything
              </Button>
            </div>
          </Group>
          <p className="settings-version">NeuralFeed {browser.runtime.getManifest().version}</p>
        </div>
      </div>

      <Dialog
        open={confirmDelete}
        onClose={() => {
          setConfirmDelete(false);
          setDeleteText('');
          setDeleteFailed(false);
        }}
        title="Delete everything?"
        description="This can’t be undone. Exports you saved are not touched."
        actions={
          <>
            <Button
              variant="quiet"
              onClick={() => {
                setConfirmDelete(false);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={deleting || deleteText.trim().toLowerCase() !== 'delete'}
              onClick={() => {
                void deleteEverything();
              }}
            >
              {deleting ? 'Deleting…' : 'Delete everything'}
            </Button>
          </>
        }
      >
        <ul className="delete-list">
          <li>Every visit, session and daily total recorded in this browser</li>
          <li>Your goals, reminders, focus sessions, blocked sites and hidden features</li>
          <li>Every setting, back to how it was at install</li>
          <li>
            In your Mac app: the daily totals this browser sent and the rules it shares. The app’s
            own record of which apps you used stays, and its time shows here again after the next
            sync.
          </li>
        </ul>
        {deleteFailed && (
          <Notice title="Delete everything didn’t finish" tone="attention">
            Some of your data may still be here. Try again; deleting twice is safe.
          </Notice>
        )}
        <label className="field" htmlFor="confirm-delete">
          <span className="field-label">Type delete to confirm</span>
          <input
            id="confirm-delete"
            className="input"
            value={deleteText}
            onChange={(e) => {
              setDeleteText(e.target.value);
            }}
            autoComplete="off"
          />
        </label>
      </Dialog>
    </div>
  );
}

function ScopeCard({
  checked,
  onSelect,
  title,
  body,
}: {
  checked: boolean;
  onSelect: () => void;
  title: string;
  body: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      data-state={checked ? 'checked' : 'unchecked'}
      className="scope-card"
      onClick={onSelect}
    >
      <span className="scope-radio" aria-hidden="true">
        {checked && <span className="scope-radio-dot" />}
      </span>
      <span className="scope-text">
        <span className="scope-title">{title}</span>
        <span className="scope-body">{body}</span>
      </span>
    </button>
  );
}

/* ---------- The Mac app (D36, PR #38's native messaging bridge) ---------- */

/** This extension's id, to paste in the Mac app's Settings, Chrome, so it may start the app. */
function ExtensionId() {
  const id = browser.runtime.id;
  const [copied, setCopied] = useState<boolean | null>(null);
  return (
    <div className="companion-id">
      <span className="companion-id-label">Extension ID</span>
      <code className="companion-id-value">{id}</code>
      <Button
        size="sm"
        variant="secondary"
        aria-label="Copy the extension ID"
        onClick={() => {
          navigator.clipboard.writeText(id).then(
            () => {
              setCopied(true);
            },
            () => {
              setCopied(false);
            },
          );
        }}
      >
        {copied ? 'Copied' : 'Copy'}
      </Button>
      {copied === false && (
        <span role="alert" className="companion-id-error">
          Could not copy. Select the ID and copy it yourself.
        </span>
      )}
    </div>
  );
}

export function CompanionCard() {
  const connected = useStored(desktopConnected, false);
  const lastSync = useStored(desktopLastSyncAt, null);
  const [allowed, setAllowed] = useState<boolean | null>(null);
  useEffect(() => {
    void browser.permissions.contains({ permissions: ['nativeMessaging'] }).then(setAllowed);
  }, [connected]);
  const connect = async () => {
    // The background connects as soon as the permission is added.
    setAllowed(await browser.permissions.request({ permissions: ['nativeMessaging'] }));
  };
  const state = connected ? 'connected' : allowed ? 'waiting' : 'none';
  const copy = {
    none: [
      'Time outside Chrome',
      'Chrome can’t record while it’s closed. The NeuralFeed Mac app adds which app is in front, never window titles or screen contents.',
    ],
    waiting: [
      'Waiting for the Mac app',
      'In NeuralFeed on your Mac, open Settings, Chrome, paste this ID and click Connect. Then reload this extension.',
    ],
    connected: [
      'Mac app connected',
      lastSync
        ? `Last synced at ${new Date(lastSync).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}. Time outside Chrome fills in on its own.`
        : 'Time outside Chrome fills in on its own.',
    ],
  } as const;
  return (
    <div className={`row-card companion is-${state}`} aria-live="polite">
      <span className="companion-icon" aria-hidden="true">
        {state === 'connected' ? (
          <Icon name="check" />
        ) : state === 'none' ? (
          <Icon name="external" />
        ) : (
          <span className="spinner" />
        )}
      </span>
      <div>
        <p className="row-card-title">{copy[state][0]}</p>
        <p className="row-card-sub">{copy[state][1]}</p>
        {state !== 'connected' && <ExtensionId />}
      </div>
      {state === 'none' && (
        <Button icon="external" onClick={() => void connect()}>
          Connect the Mac app
        </Button>
      )}
      {state === 'connected' && <Badge tone="on">Connected</Badge>}
    </div>
  );
}

/* ---------- Notifications (PR #35's nudge settings) ---------- */

function Notifications({ settings }: { settings: NudgeSettings }) {
  const [time, setTime] = useState(settings.wrapUpAt ?? '21:00');
  return (
    <>
      <Switch
        label="Evening wrap-up"
        description={
          <>
            Today in one line, at{' '}
            <select
              className="inline-select clock"
              value={time}
              onChange={(e) => {
                setTime(e.target.value);
                if (settings.wrapUpAt !== null) void setWrapUpTime(e.target.value);
              }}
              aria-label="Time of the evening wrap-up"
            >
              {WRAP_UP_TIMES.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
            .
          </>
        }
        checked={settings.wrapUpAt !== null}
        onChange={(on) => void setWrapUpTime(on ? time : null)}
      />
      <Switch
        label="Sunday readout"
        description="Your week, ready on Sunday evening. Click it to open the week."
        checked={settings.weeklyReadout}
        onChange={(on) => void setWeeklyReadout(on)}
      />
      <Switch
        label="When a goal is crossed"
        description="A quiet line, once."
        checked={settings.goalNudges}
        onChange={(on) => void setGoalNudges(on)}
      />
      <Switch
        label="Hide details in notifications"
        description="Shows only “NeuralFeed reminder”, for lock screens and shared screens."
        checked={settings.notificationPrivacy === 'generic'}
        onChange={(on) => void setNotificationPrivacy(on ? 'generic' : 'details')}
      />
      <p className="field-hint">
        No streaks, no badges, nothing that counts against you for a day away.
      </p>
    </>
  );
}

/* ---------- Goals ---------- */

function Goals() {
  const toast = useToast();
  const goals = useStored(goalsItem, []);
  const [adding, setAdding] = useState(false);
  const today = useData('goals-today', (source) => source.getTodayLive());
  const rollups = today.status === 'ready' ? today.data.rollups : [];
  return (
    <>
      {goals.length > 0 && (
        <ul className="goals">
          {goals.map((g) => {
            const p = evaluateGoal(g, rollups);
            const unit = g.kind === 'budget' || g.kind === 'bedtime' ? 'ms' : 'share';
            const reading = { current: p.value ?? 0, target: p.target, unit } as const;
            return (
              <li key={g.id} className="goal-row">
                <div className="goal-text">
                  <p className="goal-title">{GOAL_KINDS_TEXT.title(g)}</p>
                  <p className="goal-scope">{GOAL_KINDS_TEXT.scope(g)}</p>
                </div>
                <div className="goal-progress">
                  <GoalMeter
                    {...reading}
                    direction={g.kind === 'active_share_min' ? 'over' : 'under'}
                  />
                  <p className="goal-numbers">
                    <span className="num">
                      {p.value === null ? 'Not enough time yet' : goalLabel(reading)}
                    </span>{' '}
                    <span className="muted">today</span>
                  </p>
                </div>
                <Button
                  variant="quiet"
                  size="sm"
                  onClick={() => {
                    void removeGoal(g.id).then(() => {
                      toast({
                        text: 'Goal removed',
                        action: { label: 'Undo', run: () => void saveGoal(g) },
                      });
                    });
                  }}
                >
                  Remove
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      <Button
        icon="plus"
        onClick={() => {
          setAdding(true);
        }}
      >
        Add a goal
      </Button>
      <AddGoal
        open={adding}
        onClose={() => {
          setAdding(false);
        }}
        onAdd={(g) => {
          void saveGoal(g).then(() => {
            setAdding(false);
            toast({ text: 'Goal added' });
          });
        }}
      />
    </>
  );
}

type GoalKind = 'budget' | 'chosen_for_you_cap' | 'active_share_min' | 'bedtime';

function AddGoal({
  open,
  onClose,
  onAdd,
}: {
  open: boolean;
  onClose: () => void;
  onAdd: (g: Goal) => void;
}) {
  const [kind, setKind] = useState<GoalKind>('budget');
  const [platform, setPlatform] = useState<Platform>('youtube');
  const [minutes, setMinutes] = useState('30');
  const [pct, setPct] = useState('50');
  // The id is given when the goal is saved.
  const id = '';
  const goal: Goal =
    kind === 'budget'
      ? { kind, id, target: { type: 'platform', platform }, maxMsPerDay: Number(minutes) * 60_000 }
      : kind === 'bedtime'
        ? { kind, id, allowanceMs: Number(minutes) * 60_000 }
        : kind === 'chosen_for_you_cap'
          ? { kind, id, maxShare: Number(pct) / 100 }
          : { kind, id, minShare: Number(pct) / 100 };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Add a goal"
      description="A goal asks when it is crossed. It never blocks anything."
      actions={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              onAdd({ ...goal, id: crypto.randomUUID() });
            }}
          >
            Add goal
          </Button>
        </>
      }
    >
      <div className="form-stack">
        <Segmented
          label="Kind of goal"
          value={kind}
          onChange={setKind}
          options={[
            { value: 'budget', label: 'Feed time' },
            { value: 'chosen_for_you_cap', label: 'Chosen for you' },
            { value: 'active_share_min', label: 'Active share' },
            { value: 'bedtime', label: 'Bedtime' },
          ]}
        />
        {kind === 'budget' && (
          <label className="field">
            <span className="field-label">Feed</span>
            <select
              className="input select"
              value={platform}
              onChange={(e) => {
                setPlatform(e.target.value as Platform);
              }}
            >
              {PLATFORMS.map((p) => (
                <option key={p} value={p}>
                  {PLATFORM_LABELS[p]}
                </option>
              ))}
            </select>
          </label>
        )}
        {(kind === 'budget' || kind === 'bedtime') && (
          <label className="field">
            <span className="field-label">
              {kind === 'budget' ? 'At most, a day' : 'After bedtime, at most'}
            </span>
            <select
              className="input select"
              value={minutes}
              onChange={(e) => {
                setMinutes(e.target.value);
              }}
            >
              {(kind === 'bedtime'
                ? ['0', '10', '15', '30']
                : ['15', '20', '30', '45', '60', '90']
              ).map((m) => (
                <option key={m} value={m}>
                  {m} min
                </option>
              ))}
            </select>
          </label>
        )}
        {(kind === 'chosen_for_you_cap' || kind === 'active_share_min') && (
          <label className="field">
            <span className="field-label">
              {kind === 'active_share_min' ? 'At least' : 'At most'}
            </span>
            <select
              className="input select"
              value={pct}
              onChange={(e) => {
                setPct(e.target.value);
              }}
            >
              {['30', '40', '50', '60', '70'].map((v) => (
                <option key={v} value={v}>
                  {v}%
                </option>
              ))}
            </select>
          </label>
        )}
        <p className="rule-preview">{GOAL_KINDS_TEXT.title(goal)}</p>
      </div>
    </Dialog>
  );
}

/* ---------- Reminders (D42, PR #35's store) ---------- */

const KIND_LABEL: Readonly<Record<Reminder['kind'], string>> = {
  time: 'At a time',
  interval: 'Every so often',
  behaviour: 'When something happens',
};
const DAY_SETS = {
  weekdays: [1, 2, 3, 4, 5],
  everyday: [0, 1, 2, 3, 4, 5, 6],
  weekends: [0, 6],
} as const;
type DaySet = keyof typeof DAY_SETS;
const DAY_SET_LABEL: Readonly<Record<DaySet, string>> = {
  weekdays: 'weekdays',
  everyday: 'every day',
  weekends: 'weekends',
};

/** "14:00 weekdays", "Every 60 min of screen time", "On opening linkedin.com". */
export function reminderWhen(r: Reminder): string {
  if (r.kind === 'time') {
    const set = (Object.keys(DAY_SETS) as DaySet[]).find(
      (k) => DAY_SETS[k].length === r.days.length && DAY_SETS[k].every((d) => r.days.includes(d)),
    );
    return `${r.at} ${set ? DAY_SET_LABEL[set] : `${String(r.days.length)} days a week`}`;
  }
  if (r.kind === 'interval') return `Every ${String(r.everyMinutes)} min of screen time`;
  return r.trigger.type === 'site'
    ? `On opening ${r.trigger.domain}`
    : `After ${String(r.trigger.minutes)} min ${MODE_INFO[r.trigger.mode].name.toLowerCase()}`;
}

function Reminders() {
  const toast = useToast();
  const items = useStored(remindersItem, []);
  const [adding, setAdding] = useState(false);
  return (
    <>
      {items.length > 0 && (
        <ul className="reminders">
          {items.map((r) => (
            <li key={r.id} className="reminder-row">
              <span className={`reminder-kind reminder-kind-${r.kind}`} aria-hidden="true">
                <Icon
                  name={r.kind === 'time' ? 'clock' : r.kind === 'interval' ? 'refresh' : 'bell'}
                  size={14}
                />
              </span>
              <div className="reminder-text">
                <p className="reminder-line">
                  <span className="reminder-when">{reminderWhen(r)}:</span> {r.text}
                </p>
                <p className="reminder-meta">{KIND_LABEL[r.kind]}</p>
              </div>
              <Switch
                hideLabel
                label={`${reminderWhen(r)}: ${r.text}`}
                checked={r.enabled}
                onChange={(on) => void saveReminder({ ...r, enabled: on })}
              />
              <Button
                variant="quiet"
                size="sm"
                onClick={() => {
                  void removeReminder(r.id).then(() => {
                    toast({
                      text: 'Reminder removed',
                      action: { label: 'Undo', run: () => void saveReminder(r) },
                    });
                  });
                }}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Button
        icon="plus"
        onClick={() => {
          setAdding(true);
        }}
      >
        Add a reminder
      </Button>
      <AddReminder
        open={adding}
        onClose={() => {
          setAdding(false);
        }}
        onAdded={() => {
          setAdding(false);
          toast({ text: 'Reminder added' });
        }}
      />
    </>
  );
}

const MAX_TEXT = 120;

function AddReminder({
  open,
  onClose,
  onAdded,
}: {
  open: boolean;
  onClose: () => void;
  onAdded: () => void;
}) {
  const [kind, setKind] = useState<Reminder['kind']>('behaviour');
  const [time, setTime] = useState('14:00');
  const [days, setDays] = useState<DaySet>('weekdays');
  const [every, setEvery] = useState('60');
  const [trigger, setTrigger] = useState<'mode' | 'site'>('site');
  const [mode, setMode] = useState<Mode>('scroll');
  const [after, setAfter] = useState('20');
  const [site, setSite] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const isRuleDomain = useRuleDomainCheck();
  // The id is given when the reminder is saved.
  const base = { id: '', text: text.trim(), enabled: true };
  const reminder: Reminder =
    kind === 'time'
      ? { ...base, kind, days: [...DAY_SETS[days]], at: time }
      : kind === 'interval'
        ? { ...base, kind, everyMinutes: Number(every) }
        : {
            ...base,
            kind,
            echoIntention: true,
            trigger:
              trigger === 'site'
                ? { type: 'site', domain: site.trim().toLowerCase() }
                : { type: 'mode', mode, minutes: Number(after) },
          };
  const siteOk =
    kind !== 'behaviour' || trigger !== 'site' || isRuleDomain(site.trim().toLowerCase());
  const add = async () => {
    setError(null);
    try {
      await saveReminder({ ...reminder, id: crypto.randomUUID() });
      setText('');
      onAdded();
    } catch (cause) {
      setError(
        cause instanceof RangeError
          ? cause.message
          : 'This reminder couldn’t be saved. Check the site and the text.',
      );
    }
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Add a reminder"
      description="One line, in your words. It arrives at most once every 10 minutes."
      actions={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!text.trim() || !siteOk} onClick={() => void add()}>
            Add reminder
          </Button>
        </>
      }
    >
      <div className="form-stack">
        <Segmented
          label="Kind of reminder"
          value={kind}
          onChange={setKind}
          options={[
            { value: 'time', label: 'At a time' },
            { value: 'interval', label: 'Every so often' },
            { value: 'behaviour', label: 'When…' },
          ]}
        />
        {kind === 'time' && (
          <div className="form-row">
            <label className="field">
              <span className="field-label">Time</span>
              <input
                className="input clock"
                type="time"
                value={time}
                onChange={(e) => {
                  setTime(e.target.value);
                }}
              />
            </label>
            <label className="field">
              <span className="field-label">Days</span>
              <select
                className="input select"
                value={days}
                onChange={(e) => {
                  setDays(e.target.value as DaySet);
                }}
              >
                {(Object.keys(DAY_SETS) as DaySet[]).map((k) => (
                  <option key={k} value={k}>
                    {DAY_SET_LABEL[k].charAt(0).toUpperCase() + DAY_SET_LABEL[k].slice(1)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        {kind === 'interval' && (
          <label className="field">
            <span className="field-label">Every</span>
            <select
              className="input select"
              value={every}
              onChange={(e) => {
                setEvery(e.target.value);
              }}
            >
              {['20', '30', '45', '60', '90'].map((m) => (
                <option key={m} value={m}>
                  {m} min of screen time
                </option>
              ))}
            </select>
          </label>
        )}
        {kind === 'behaviour' && (
          <>
            <Segmented
              size="sm"
              label="What sets it off"
              value={trigger}
              onChange={setTrigger}
              options={[
                { value: 'site', label: 'Opening a site' },
                { value: 'mode', label: 'Time in a mode' },
              ]}
            />
            {trigger === 'site' ? (
              <label className="field">
                <span className="field-label">Site</span>
                <input
                  className="input"
                  value={site}
                  placeholder="e.g. linkedin.com"
                  onChange={(e) => {
                    setSite(e.target.value);
                  }}
                  autoComplete="off"
                />
              </label>
            ) : (
              <div className="form-row">
                <label className="field">
                  <span className="field-label">After</span>
                  <select
                    className="input select"
                    value={after}
                    onChange={(e) => {
                      setAfter(e.target.value);
                    }}
                  >
                    {['10', '20', '30', '45'].map((m) => (
                      <option key={m} value={m}>
                        {m} min
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">Mode</span>
                  <select
                    className="input select"
                    value={mode}
                    onChange={(e) => {
                      setMode(e.target.value as Mode);
                    }}
                  >
                    {MODES.map((m) => (
                      <option key={m} value={m}>
                        {MODE_INFO[m].name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
          </>
        )}
        <label className="field">
          <span className="field-label">Say</span>
          <input
            className="input"
            value={text}
            maxLength={MAX_TEXT}
            placeholder="Time for a break?"
            onChange={(e) => {
              setText(e.target.value.replace(/[\r\n]/g, ' '));
            }}
          />
          <span className="field-hint">
            {MAX_TEXT - text.length} characters left. Ask, don’t scold: “time for a break?”, not
            “stop wasting time”.
          </span>
        </label>
        {text.trim() && (
          <p className="rule-preview">
            {reminderWhen(reminder)}: {text.trim()}
          </p>
        )}
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
