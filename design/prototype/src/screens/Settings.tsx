import { useState, type ReactNode } from 'react';
import * as RadioGroup from '@radix-ui/react-radio-group';
import { GOALS, NOTIFICATIONS, REMINDERS, SITES, MODES, type Reminder, type ReminderKind } from '../data';
import { MacNotification } from './Notifications';
import { SiteIcon } from '../logos';
import { Button, Switch, Dialog, useToast, Notice, Segmented } from '../ui';
import { GoalMeter, goalLabel } from '../charts';
import { Icon } from '../icons';
import { PageHeader } from './shared';
import { PlatformToggles } from './Feeds';

const SECTIONS = [
  ['scope', 'What to track'],
  ['goals', 'Goals'],
  ['notifications', 'Notifications'],
  ['reminders', 'Reminders'],
  ['nudges', 'Nudges'],
  ['bedtime', 'Bedtime'],
  ['privacy', 'Privacy and data'],
] as const;

export function SettingsView() {
  const toast = useToast();
  const [scope, setScope] = useState<'feeds' | 'browser'>('browser');
  const [nudges, setNudges] = useState({ scroll: true, goals: true });
  const [notify, setNotify] = useState({ evening: true, weekly: true, goal: false });
  const [evening, setEvening] = useState(NOTIFICATIONS.evening.time);
  const [bedtime, setBedtime] = useState('23:00');
  const [retention, setRetention] = useState('30');
  const [threshold, setThreshold] = useState('20');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteText, setDeleteText] = useState('');
  const [paused, setPaused] = useState(false);

  return (
    <div className="page page-settings">
      <PageHeader title="Settings" sub="Everything here stays on this device. NeuralFeed makes no network requests." />
      <div className="settings">
        <nav className="settings-nav" aria-label="Settings sections">
          <ul>
            {SECTIONS.map(([id, label]) => (
              <li key={id}>
                <a href={'#/settings'} onClick={(e) => { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="settings-body">
          <Group id="scope" title="What to track" sub="You can change this at any time.">
            <RadioGroup.Root className="scope-cards" value={scope} onValueChange={(v) => setScope(v as 'feeds' | 'browser')} aria-label="Tracking scope">
              <ScopeCard value="browser" title="Whole browser" body="Every site, so the day view is complete. Chrome asks once for access to all sites." />
              <ScopeCard value="feeds" title="Feeds only" body="The six feeds you turn on below. Each asks Chrome for access to its own site." />
            </RadioGroup.Root>
            <p className="field-hint">
              <Icon name="lock" size={14} /> Stored per site: the domain, its category and minutes in each mode. Never addresses, page titles, text or what you type.
            </p>
            <h3 className="group-subtitle">Feeds</h3>
            <PlatformToggles compact />
            <CompanionCard />
          </Group>

          <Group id="goals" title="Goals" sub="Crossing a goal asks; it never blocks. A site with a daily limit has its nudge step there, in Limits, instead of a goal.">
            <ul className="goals">
              {GOALS.map((g) => (
                <li key={g.id} className="goal-row">
                  <div className="goal-text">
                    <p className="goal-title">{g.label}</p>
                    <p className="goal-scope">{g.scope}</p>
                  </div>
                  <div className="goal-progress">
                    <GoalMeter current={g.current} target={g.target} unit={g.unit} direction={g.direction} />
                    <p className="goal-numbers">
                      <span className="num">{goalLabel(g)}</span> <span className="muted">{g.period}</span>
                    </p>
                  </div>
                  <Button variant="quiet" size="sm">
                    Edit
                  </Button>
                </li>
              ))}
            </ul>
            <Button icon="plus">Add a goal</Button>
          </Group>

          <Group id="notifications" title="Notifications" sub="Each is one line about what happened. None is on unless you turn it on, except the Sunday readout.">
            <Switch
              label="Evening wrap-up"
              description={
                <>
                  Today in one line, at{' '}
                  <select className="inline-select clock" value={evening} onChange={(e) => setEvening(e.target.value)} aria-label="Time of the evening wrap-up">
                    {['19:00', '20:00', '21:00', '22:00'].map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                  .
                </>
              }
              checked={notify.evening}
              onChange={(v) => setNotify((n) => ({ ...n, evening: v }))}
            />
            {notify.evening && <MacNotification title={NOTIFICATIONS.evening.title} body={NOTIFICATIONS.evening.body} time={evening} />}
            <Switch
              label="Sunday readout"
              description="Your week, ready on Sunday evening. Tap it to open the week."
              checked={notify.weekly}
              onChange={(v) => setNotify((n) => ({ ...n, weekly: v }))}
            />
            <Switch
              label="When a goal is met"
              description="A quiet line, once. Nothing when a goal is missed."
              checked={notify.goal}
              onChange={(v) => setNotify((n) => ({ ...n, goal: v }))}
            />
            <p className="field-hint">No streaks, no badges, nothing that counts against you for a day away.</p>
          </Group>

          <Group id="reminders" title="Reminders" sub="Your own words, at a time, every so often, or when something happens. At most one every 10 minutes.">
            <Reminders />
          </Group>

          <Group id="nudges" title="Nudges" sub="Off unless you turn them on. At most one every 15 minutes.">
            <Switch
              label="Ask during a long scroll"
              description={
                <>
                  After{' '}
                  <select className="inline-select" value={threshold} onChange={(e) => setThreshold(e.target.value)} aria-label="Minutes of continuous scrolling">
                    <option value="10">10</option>
                    <option value="20">20</option>
                    <option value="30">30</option>
                    <option value="45">45</option>
                  </select>{' '}
                  minutes of continuous scrolling in one feed.
                </>
              }
              checked={nudges.scroll}
              onChange={(v) => setNudges((n) => ({ ...n, scroll: v }))}
            />
            <Switch
              label="Ask when a goal is crossed"
              description="One card, the moment it happens."
              checked={nudges.goals}
              onChange={(v) => setNudges((n) => ({ ...n, goals: v }))}
            />
            <p className="field-hint">On LinkedIn, nudges arrive as a system notification, because NeuralFeed never changes how LinkedIn looks.</p>
          </Group>

          <Group id="bedtime" title="Bedtime" sub="Time on screen after this counts as after bedtime.">
            <div className="field-row">
              <label htmlFor="bedtime-input" className="field-label">
                Bedtime
              </label>
              <select id="bedtime-input" className="input select clock" value={bedtime} onChange={(e) => setBedtime(e.target.value)}>
                {['21:30', '22:00', '22:30', '23:00', '23:30', '00:00', '00:30', '01:00'].map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <p className="field-hint">Days roll over at 04:00, so a late session counts towards the day it started.</p>
          </Group>

          <Group id="privacy" title="Privacy and data">
            <dl className="stored">
              <div>
                <dt>Kept</dt>
                <dd>Domain, category and minutes per mode; for feeds, the format, source, topic and creator handle of each post.</dd>
              </div>
              <div>
                <dt>Never kept</dt>
                <dd>Addresses, page titles, post or page text, images, comments, or anything you type.</dd>
              </div>
              <div>
                <dt>Sent anywhere</dt>
                <dd>Nothing. There is no account and no server.</dd>
              </div>
            </dl>
            <div className="field-row">
              <label htmlFor="retention" className="field-label">
                Keep detailed records for
              </label>
              <select id="retention" className="input select" value={retention} onChange={(e) => setRetention(e.target.value)}>
                <option value="7">7 days</option>
                <option value="14">14 days</option>
                <option value="30">30 days</option>
              </select>
            </div>
            <p className="field-hint">After that only daily totals stay, so weeks can still be compared.</p>
            <div className="button-row">
              <Button icon="download" onClick={() => toast({ text: 'Saved neuralfeed-export-2026-12-19.json' })}>
                Export JSON
              </Button>
              <Button icon="download" onClick={() => toast({ text: 'Saved neuralfeed-export-2026-12-19.csv' })}>
                Export CSV
              </Button>
              <Button icon={paused ? 'play' : 'pause'} onClick={() => setPaused((p) => !p)}>
                {paused ? 'Resume tracking' : 'Pause for 1 hour'}
              </Button>
            </div>
            {paused && <Notice title="Paused until 19:40">Nothing is recorded until then. You can resume at any time.</Notice>}
            <div className="danger-zone">
              <div>
                <p className="row-card-title">Delete everything</p>
                <p className="row-card-sub">Removes every record and setting from this browser. It can’t be undone.</p>
              </div>
              <Button variant="danger" icon="trash" onClick={() => setConfirmDelete(true)}>
                Delete everything
              </Button>
            </div>
          </Group>
          <p className="settings-version">Scoring version 3.0.0 · NeuralFeed 3.0.0</p>
        </div>
      </div>

      <Dialog
        open={confirmDelete}
        onClose={() => {
          setConfirmDelete(false);
          setDeleteText('');
        }}
        title="Delete everything?"
        description="Every record, goal and setting in this browser is removed. Exports you saved are not touched. This can’t be undone."
        actions={
          <>
            <Button variant="quiet" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={deleteText.trim().toLowerCase() !== 'delete'}
              onClick={() => {
                setConfirmDelete(false);
                setDeleteText('');
                toast({ text: 'Everything was deleted' });
              }}
            >
              Delete everything
            </Button>
          </>
        }
      >
        <label className="field" htmlFor="confirm-delete">
          <span className="field-label">Type delete to confirm</span>
          <input id="confirm-delete" className="input" value={deleteText} onChange={(e) => setDeleteText(e.target.value)} autoComplete="off" />
        </label>
      </Dialog>
    </div>
  );
}

function Group({ id, title, sub, children }: { id: string; title: string; sub?: string; children: ReactNode }) {
  return (
    <section id={id} className="group" aria-labelledby={id + '-title'}>
      <div className="group-head">
        <h2 id={id + '-title'} className="group-title">
          {title}
        </h2>
        {sub && <p className="group-sub">{sub}</p>}
      </div>
      <div className="group-body">{children}</div>
    </section>
  );
}

export function ScopeCard({ value, title, body }: { value: string; title: string; body: string }) {
  return (
    <RadioGroup.Item value={value} className="scope-card">
      <span className="scope-radio" aria-hidden="true">
        <RadioGroup.Indicator className="scope-radio-dot" />
      </span>
      <span className="scope-text">
        <span className="scope-title">{title}</span>
        <span className="scope-body">{body}</span>
      </span>
    </RadioGroup.Item>
  );
}

/* ---------- Desktop companion: time outside Chrome (D43) ---------- */

type CompanionState = 'none' | 'downloading' | 'waiting' | 'connected';

export function CompanionCard({ compact = false }: { compact?: boolean }) {
  const [st, setSt] = useState<CompanionState>('none');
  const get = () => {
    setSt('downloading');
    window.setTimeout(() => setSt('waiting'), 1200);
    window.setTimeout(() => setSt('connected'), 3200);
  };
  const copy: Record<CompanionState, [string, string]> = {
    none: ['Time outside Chrome', 'Chrome can’t record while it’s closed. The Mac companion adds which app is in front, never window titles or screen contents.'],
    downloading: ['Downloading NeuralFeed Companion', 'NeuralFeed-Companion.dmg, 4.2 MB. Open it when it finishes.'],
    waiting: ['Waiting for the app', 'Open NeuralFeed Companion from Applications. It connects on its own.'],
    connected: ['Companion connected', 'Starts at login and fills in time outside Chrome when Chrome opens again.'],
  };
  return (
    <div className={`row-card companion is-${st}${compact ? ' row-card-compact' : ''}`} aria-live="polite">
      <span className="companion-icon" aria-hidden="true">
        {st === 'connected' ? <Icon name="check" /> : st === 'none' ? <Icon name="external" /> : <span className="spinner" />}
      </span>
      <div>
        <p className="row-card-title">{copy[st][0]}</p>
        <p className="row-card-sub">{copy[st][1]}</p>
      </div>
      {st === 'none' && (
        <Button icon="download" onClick={get}>
          Get the Mac app
        </Button>
      )}
      {st === 'connected' && <span className="badge badge-on">Connected</span>}
    </div>
  );
}

/* ---------- Reminders (D42) ---------- */

const KIND_LABEL: Record<ReminderKind, string> = { time: 'At a time', interval: 'Every so often', behaviour: 'When something happens' };

function Reminders() {
  const toast = useToast();
  const [items, setItems] = useState<Reminder[]>(REMINDERS);
  const [adding, setAdding] = useState(false);
  return (
    <>
      <ul className="reminders">
        {items.map((r) => (
          <li key={r.id} className="reminder-row">
            <span className={`reminder-kind reminder-kind-${r.kind}`} aria-hidden="true">
              <Icon name={r.kind === 'time' ? 'clock' : r.kind === 'interval' ? 'refresh' : 'bell'} size={14} />
            </span>
            <div className="reminder-text">
              <p className="reminder-line">
                <span className="reminder-when">{r.when}:</span> {r.text.toLowerCase()}
              </p>
              <p className="reminder-meta">
                {KIND_LABEL[r.kind]} · {r.via}
              </p>
            </div>
            <Switch hideLabel label={`${r.when}: ${r.text}`} checked={r.on} onChange={(on) => setItems((xs) => xs.map((x) => (x.id === r.id ? { ...x, on } : x)))} />
          </li>
        ))}
      </ul>
      <Button icon="plus" onClick={() => setAdding(true)}>
        Add a reminder
      </Button>
      <AddReminder
        open={adding}
        onClose={() => setAdding(false)}
        onAdd={(r) => {
          setItems((xs) => [...xs, r]);
          setAdding(false);
          toast({ text: 'Reminder added', action: { label: 'Undo', run: () => setItems((xs) => xs.filter((x) => x.id !== r.id)) } });
        }}
      />
    </>
  );
}

function AddReminder({ open, onClose, onAdd }: { open: boolean; onClose: () => void; onAdd: (r: Reminder) => void }) {
  const [kind, setKind] = useState<ReminderKind>('behaviour');
  const [time, setTime] = useState('14:00');
  const [days, setDays] = useState('weekdays');
  const [every, setEvery] = useState('60');
  const [trigger, setTrigger] = useState<'mode' | 'site'>('site');
  const [mode, setMode] = useState('scroll');
  const [after, setAfter] = useState('20');
  const [site, setSite] = useState('linkedin.com');
  const [text, setText] = useState('You came for messages');
  const [via, setVia] = useState<'notification' | 'card'>('notification');
  const cardBlocked = kind === 'behaviour' && trigger === 'site' && site === 'linkedin.com';
  const when =
    kind === 'time'
      ? `${time} ${days}`
      : kind === 'interval'
        ? `Every ${every} min of screen time`
        : trigger === 'mode'
          ? `After ${after} min ${MODES.find((m) => m.id === mode)?.label.toLowerCase()}`
          : `On opening ${site}`;
  const matches = SITES.filter((s) => s.domain.includes(site.toLowerCase()) && s.domain !== site).slice(0, 5);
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
          <Button
            variant="primary"
            disabled={!text.trim()}
            onClick={() => onAdd({ id: 'n' + Date.now(), kind, when, text: text.trim(), on: true, via: via === 'card' && !cardBlocked ? 'Card on the page' : 'Notification' })}
          >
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
              <input className="input clock" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">Days</span>
              <select className="input select" value={days} onChange={(e) => setDays(e.target.value)}>
                <option value="weekdays">Weekdays</option>
                <option value="every day">Every day</option>
                <option value="weekends">Weekends</option>
              </select>
            </label>
          </div>
        )}
        {kind === 'interval' && (
          <label className="field">
            <span className="field-label">Every</span>
            <select className="input select" value={every} onChange={(e) => setEvery(e.target.value)}>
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
              <div className="field combo">
                <label className="field-label" htmlFor="rem-site">
                  Site
                </label>
                <input id="rem-site" className="input" value={site} onChange={(e) => setSite(e.target.value)} autoComplete="off" aria-autocomplete="list" aria-controls="rem-site-list" />
                {matches.length > 0 && (
                  <ul id="rem-site-list" className="combo-list" role="listbox" aria-label="Your sites">
                    {matches.map((s) => (
                      <li key={s.domain} role="option" aria-selected={false} tabIndex={0} onClick={() => setSite(s.domain)} onKeyDown={(e) => e.key === 'Enter' && setSite(s.domain)}>
                        <SiteIcon domain={s.domain} size={20} /> {s.domain}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : (
              <div className="form-row">
                <label className="field">
                  <span className="field-label">After</span>
                  <select className="input select" value={after} onChange={(e) => setAfter(e.target.value)}>
                    {['10', '20', '30', '45'].map((m) => (
                      <option key={m} value={m}>
                        {m} min
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">Mode</span>
                  <select className="input select" value={mode} onChange={(e) => setMode(e.target.value)}>
                    {MODES.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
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
          <input className="input" value={text} maxLength={60} onChange={(e) => setText(e.target.value)} />
          <span className="field-hint">{60 - text.length} characters left. Ask, don’t scold: “time for a break?”, not “stop wasting time”.</span>
        </label>
        <fieldset className="field">
          <legend className="field-label">Show it as</legend>
          <Segmented
            size="sm"
            label="Show it as"
            value={cardBlocked ? 'notification' : via}
            onChange={setVia}
            options={[
              { value: 'notification', label: 'Notification' },
              { value: 'card', label: 'Card on the page' },
            ]}
          />
          {cardBlocked && <span className="field-hint">On LinkedIn it’s always a notification: NeuralFeed never changes the page.</span>}
        </fieldset>
        <div className="reminder-preview" aria-label="Preview">
          <span className="field-label">Preview</span>
          <MacNotification title="Reminder" body={`${when}: ${text.trim().toLowerCase() || '…'}`} />
        </div>
      </div>
    </Dialog>
  );
}
