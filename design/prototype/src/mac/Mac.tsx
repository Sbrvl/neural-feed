import { useState, type ReactNode } from 'react';
import { DESKTOP_APPS, TODAY, MAC_TODAY_SPANS, TODAY_NOW, FOCUS_SESSION_LENGTHS, MAC_TODAY, SCOPE_LABEL, notificationsFor, modeLabel, modeColor, summarise, type AppRule } from '../data';
import { minutes, percent } from '../format';
import { href, navigate } from '../router';
import { Icon, type IconName } from '../icons';
import { Button, Segmented, Switch, Figure } from '../ui';
import { DayStrip, ModeRing } from '../charts';
import { AppIcon } from './AppIcon';
import { AppTile } from '../logos';
import { ScopeProvider } from '../scope';
import { MacNotification, REMINDER_ACTIONS } from '../screens/Notifications';
import { PlatformToggles } from '../screens/Feeds';

/* ---------- Pieces ---------- */

function TrafficLights() {
  return (
    <span className="traffic" aria-hidden="true">
      <span />
      <span />
      <span />
    </span>
  );
}

/** A macOS desktop: wallpaper, menu bar, and whatever sits on it. */
export function MacDesktop({ children, menubar = true, ringOpen = false }: { children: ReactNode; menubar?: boolean; ringOpen?: boolean }) {
  return (
    <div className="platform-mac mac-desktop">
      {menubar && <MenuBar open={ringOpen} />}
      <div className="mac-desktop-body">{children}</div>
    </div>
  );
}

function MenuBar({ open }: { open: boolean }) {
  return (
    <div className="menubar" aria-hidden="true">
      <span className="menubar-app">NeuralFeed</span>
      <span>File</span>
      <span>Edit</span>
      <span>View</span>
      <span>Window</span>
      <span>Help</span>
      <span className="menubar-spacer" />
      <span className={`menubar-ring${open ? ' is-open' : ''}`}>
        <MenuBarGlyph share={summarise(MAC_TODAY_SPANS).active} />
      </span>
      <span className="menubar-clock">Sat 19 Dec 18:40</span>
    </div>
  );
}

/**
 * The menu bar extra: an 18 pt template image, so one colour that macOS tints for light, dark and
 * highlighted menu bars. A thin track and a heavier arc for today's active share; no mode colours.
 */
function MenuBarGlyph({ share }: { share: number }) {
  const r = 6.5;
  const c = 2 * Math.PI * r;
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" className="menubar-glyph" aria-hidden="true">
      <circle cx="9" cy="9" r={r} fill="none" stroke="currentColor" strokeWidth="1.5" opacity="0.35" />
      <circle cx="9" cy="9" r={r} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeDasharray={`${share * c} ${c}`} transform="rotate(-90 9 9)" />
    </svg>
  );
}

/* ---------- App window ---------- */

const MAC_NAV: { id: string; label: string; icon: IconName }[] = [
  { id: 'today', label: 'Today', icon: 'clock' },
  { id: 'week', label: 'Week', icon: 'week' },
  { id: 'sites', label: 'Sites and apps', icon: 'platforms' },
  { id: 'feeds', label: 'Feeds', icon: 'feeds' },
  { id: 'focus', label: 'Limits', icon: 'target' },
];

/**
 * The Mac app window: hidden title bar, traffic lights inset into a translucent sidebar, the shared
 * dashboard views on the right. The same views render in the extension's dashboard page.
 */
export function MacWindow({ active, children }: { active: string; children: ReactNode }) {
  return (
    <MacDesktop>
      <div className="macwin" role="application" aria-label="NeuralFeed window">
        <aside className="macwin-sidebar">
          <TrafficLights />
          <nav aria-label="NeuralFeed">
            <ul className="macnav">
              {MAC_NAV.map((n) => (
                <li key={n.id}>
                  <a className="macnav-link" href={href('/mac/' + n.id)} aria-current={active === n.id ? 'page' : undefined}>
                    <Icon name={n.icon} />
                    {n.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <div className="macwin-status">
            <ModeRing spans={MAC_TODAY_SPANS} size={20} stroke={3} now={TODAY_NOW} />
            <span>
              Recording
              <small>On this Mac</small>
            </span>
          </div>
        </aside>
        <div className="macwin-content">
          <MacToolbar active={active} />
          <main id="main" tabIndex={-1} className="main macwin-main">
            <ScopeProvider value="mac">{children}</ScopeProvider>
          </main>
        </div>
      </div>
    </MacDesktop>
  );
}

/** What the unified toolbar names for each view: the title, then the period it shows. */
const MAC_TITLES: Record<string, { title: string; sub: string; dated: boolean }> = {
  today: { title: 'Today', sub: 'Saturday, Dec 19', dated: true },
  week: { title: 'Week 50', sub: 'Dec 7 – 13', dated: true },
  sites: { title: 'Sites and apps', sub: 'Dec 7 – 13', dated: true },
  feeds: { title: 'Feeds', sub: 'Dec 7 – 13', dated: true },
  focus: { title: 'Limits', sub: 'Apps, sites and the focus timer', dated: false },
};

/** A unified title bar and toolbar, as in Notes or Calendar: the title, the date arrows, Share. */
function MacToolbar({ active }: { active: string }) {
  const t = MAC_TITLES[active] ?? MAC_TITLES.today!;
  return (
    <header className="macwin-toolbar">
      <div className="macwin-toolbar-title">
        <h1>{t.title}</h1>
        <p>{t.sub}</p>
      </div>
      {t.dated && (
        <div className="macwin-toolbar-group" role="group" aria-label="Period">
          <button type="button" className="mac-tool" aria-label="Previous">
            <Icon name="chevronLeft" />
          </button>
          <button type="button" className="mac-tool" aria-label="Next" disabled>
            <Icon name="chevronRight" />
          </button>
        </div>
      )}
      {t.dated && (
        <button type="button" className="mac-tool" aria-label="Share">
          <Icon name="share" />
        </button>
      )}
    </header>
  );
}

/* ---------- Menu bar panel ---------- */

export function MenuBarBoard() {
  return (
    <div className="mac-boards">
      <MacDesktop ringOpen>
        <div className="menupanel-anchor">
          <MenuBarPanel />
        </div>
      </MacDesktop>
      <div className="board-row mac-board-row">
        <figure className="board-item">
          <MenuBarPanel focus />
          <figcaption>Focus timer running: hidden apps return when it ends</figcaption>
        </figure>
        <figure className="board-item">
          <MenuBarPanel paused />
          <figcaption>Paused from the panel</figcaption>
        </figure>
      </div>
    </div>
  );
}

/** "7 h 51" for the panel's one line: the unit is clear from the hours. */
const short = (m: number) => minutes(m).replace(/ min$/, '');
const hiddenApps = DESKTOP_APPS.filter((a) => a.rule === 'hide').map((a) => a.name);

export function MenuBarPanel({ focus = false, paused = false }: { focus?: boolean; paused?: boolean }) {
  const s = summarise(MAC_TODAY_SPANS);
  const [len, setLen] = useState('50');
  const [running, setRunning] = useState(focus);
  return (
    <div className="menupanel" role="dialog" aria-label="NeuralFeed today">
      <div className="menupanel-hero">
        <ModeRing spans={MAC_TODAY_SPANS} size={56} stroke={7} now={TODAY_NOW} />
        <div>
          <p className="metric-label">
            Active today <span className="metric-tag metric-tag-scope">{SCOPE_LABEL.mac}</span>
          </p>
          <Figure value={percent(s.active)} size="title" />
          <p className="menupanel-sub">
            {minutes(MAC_TODAY.total)} on screen · {s.focusBlocks} focus blocks
          </p>
        </div>
      </div>
      <DayStrip spans={MAC_TODAY_SPANS} now={TODAY_NOW} height={22} label="Today by mode" from={240} />
      {/* Feeds are part of Chrome's time, so they sit inside it rather than beside it. */}
      <p className="menupanel-split num">
        <span>
          Chrome {short(MAC_TODAY.browser)} <span className="menupanel-feeds">(feeds {short(TODAY.feedMinutes)})</span>
        </span>
        <span aria-hidden="true">·</span>
        <span>Apps {short(MAC_TODAY.apps)}</span>
      </p>
      <div className="menupanel-focus">
        {running ? (
          <>
            <p className="menupanel-running">
              <strong className="num">18 min left</strong>
              <span>{hiddenApps.slice(0, 2).join(', ')} and {hiddenApps.length - 2} more hidden</span>
            </p>
            <Button size="sm" variant="quiet" onClick={() => setRunning(false)}>
              End now
            </Button>
          </>
        ) : (
          <>
            <Segmented size="sm" label="Focus length" value={len} onChange={setLen} options={FOCUS_SESSION_LENGTHS.map((m) => ({ value: String(m), label: m + ' min' }))} />
            <Button size="sm" variant="primary" onClick={() => setRunning(true)}>
              Start timer
            </Button>
          </>
        )}
      </div>
      <ul className="menupanel-menu" role="menu">
        <li role="menuitem" tabIndex={0} className={paused ? 'is-on' : undefined}>
          <span>{paused ? 'Resume recording' : 'Pause for 1 hour'}</span>
          {paused && <span className="menupanel-meta">Paused until 19:40</span>}
        </li>
        <li role="menuitem" tabIndex={-1}>
          <span>Open NeuralFeed</span>
          <kbd>⌘O</kbd>
        </li>
        <li role="menuitem" tabIndex={-1}>
          <span>Settings…</span>
          <kbd>⌘,</kbd>
        </li>
        <li role="menuitem" tabIndex={-1}>
          <span>Quit NeuralFeed</span>
          <kbd>⌘Q</kbd>
        </li>
      </ul>
    </div>
  );
}

/* ---------- Notifications ---------- */

export function MacNotificationsBoard() {
  // The app counts Chrome and apps, so its readouts quote the whole-Mac totals and say so.
  const notes = notificationsFor('mac');
  return (
    <MacDesktop>
      <div className="mac-notes">
        {/* Newest first, all before 18:40; the 21:00 wrap-up is shown as a preview in first run. */}
        <MacNotification title="Reminder" body="60 min on screen: time for a break?" time="18:12" source="app" actions={REMINDER_ACTIONS} />
        <MacNotification source="app" title={notes.goal.title} body={notes.goal.body} time="16:02" />
        <MacNotification source="app" title={notes.focusEnd.title} body={notes.focusEnd.body} time="15:10" />
        <MacNotification source="app" title={notes.weekly.title} body={notes.weekly.body} time="Sunday" />
      </div>
      <div className="mac-notes-caption">
        <p className="eyebrow">Native notifications · Mac app</p>
        <h1 className="board-title">Sent by NeuralFeed, not by Chrome</h1>
        <p className="page-sub">From the app, notifications arrive under NeuralFeed's own icon and arrive even when Chrome is closed. The extension alone still sends them through Chrome.</p>
      </div>
    </MacDesktop>
  );
}

/* ---------- App icon ---------- */

export function AppIconBoard() {
  return (
    <div className="board">
      <div className="board-head">
        <p className="eyebrow">App icon · concept</p>
        <h1 className="board-title">A day, mostly yours</h1>
        <p className="page-sub">Today’s ring around the feed mark, on a paper squircle that follows the macOS grid: an 824 px body in a 1024 canvas, the built-in shadow below.</p>
      </div>
      <div className="icon-row">
        <figure className="board-item icon-tile icon-tile-light">
          <AppIcon size={320} look="light" title="NeuralFeed app icon, light" />
          <figcaption>Light</figcaption>
        </figure>
        <figure className="board-item icon-tile icon-tile-dark">
          <AppIcon size={320} look="dark" title="NeuralFeed app icon, dark" />
          <figcaption>Dark</figcaption>
        </figure>
        <figure className="board-item icon-tile icon-tile-grid">
          <AppIcon size={320} look="light" grid title="NeuralFeed app icon on the macOS icon grid" />
          <figcaption>On the grid: body, ring keylines, centre</figcaption>
        </figure>
      </div>
      <div className="icon-sizes" aria-label="Sizes">
        {[16, 32, 64, 128, 256].map((s) => (
          <figure key={s} className="icon-size">
            <AppIcon size={s} look="light" />
            <figcaption className="num">{s}</figcaption>
          </figure>
        ))}
      </div>
      <div className="dock" aria-label="In the Dock">
        {['xcode', 'figma', 'notion', 'googlechrome'].map((id) => (
          <AppTile key={id} id={id} name={id} size={40} />
        ))}
        <span className="dock-nf">
          <AppIcon size={52} />
          <span className="dock-dot" />
        </span>
        {['spotify', 'imessage'].map((id) => (
          <AppTile key={id} id={id} name={id} size={40} />
        ))}
      </div>
    </div>
  );
}

/* ---------- First run ---------- */

const STEPS = 6;

export function MacWelcome({ step }: { step: number }) {
  const n = Math.min(Math.max(step, 1), STEPS);
  return (
    <MacDesktop>
      <div className="macwin macwin-welcome" role="dialog" aria-label="Welcome to NeuralFeed">
        <div className="welcome-top">
          <TrafficLights />
        </div>
        <div className="welcome-body">{WELCOME[n - 1]}</div>
        <ol className="welcome-dots" aria-label={`Step ${n} of ${STEPS}`}>
          {Array.from({ length: STEPS }, (_, i) => (
            <li key={i} className={i + 1 <= n ? 'is-done' : undefined} />
          ))}
        </ol>
        <div className="welcome-actions">
          {n > 1 ? (
            <a className="btn btn-quiet btn-md" href={href('/mac/welcome/' + (n - 1))}>
              Back
            </a>
          ) : (
            <span />
          )}
          {n === 2 && (
            <a className="btn btn-quiet btn-md welcome-skip" href={href('/mac/welcome/5')}>
              Apps only for now
            </a>
          )}
          {n === 2 ? (
            // Waiting for the extension: Continue unlocks once Chrome connects (step 3).
            <button type="button" className="btn btn-primary btn-md" disabled>
              Continue
            </button>
          ) : (
            <a className="btn btn-primary btn-md" href={href(n < STEPS ? '/mac/welcome/' + (n + 1) : '/mac/today')}>
              {n < STEPS ? 'Continue' : 'Open Today'}
            </a>
          )}
        </div>
      </div>
    </MacDesktop>
  );
}

const WELCOME: ReactNode[] = [
  <>
    <AppIcon size={96} />
    <h1 className="welcome-title">See where your day on the Mac goes.</h1>
    <p className="welcome-lede">Apps and sites, sorted into modes like creating, reading and scrolling. It all stays on this Mac.</p>
    <div className="welcome-demo">
      <DayStrip spans={MAC_TODAY_SPANS} now={TODAY_NOW} height={32} label="A sample day by mode" />
    </div>
  </>,
  <>
    <span className="welcome-pair" aria-hidden="true">
      <AppIcon size={64} />
      <span className="welcome-link" />
      <AppTile id="googlechrome" name="Chrome" size={40} />
    </span>
    <h1 className="welcome-title">Add the Chrome extension.</h1>
    <p className="welcome-lede">The app sees which app is in front. Only the extension can tell a feed from an article, or what a platform chose for you.</p>
    <div className="welcome-card">
      <Button variant="secondary" icon="external" onClick={() => window.setTimeout(() => navigate('/mac/welcome/3'), 1200)}>
        Open in the Chrome Web Store
      </Button>
      <p className="welcome-status">
        <span className="spinner" aria-hidden="true" /> Waiting for the extension
      </p>
    </div>
  </>,
  <>
    <span className="welcome-pair" aria-hidden="true">
      <AppIcon size={64} />
      <span className="welcome-link is-on" />
      <AppTile id="googlechrome" name="Chrome" size={40} />
    </span>
    <h1 className="welcome-title">Connected to Chrome.</h1>
    <p className="welcome-lede">The extension hands this app minutes per site and mode, inside this Mac. Nothing leaves it, and Chrome time is never counted twice.</p>
    <div className="welcome-card">
      <p className="welcome-status is-ok">
        <Icon name="check" size={14} /> Chrome · Personal profile
      </p>
      <p className="welcome-note">Another profile? Add the extension there too; each one connects on its own.</p>
    </div>
  </>,
  <>
    <h1 className="welcome-title">Which feeds should it read?</h1>
    <p className="welcome-lede">On these, the extension also notes what the feed chose for you. Turn any of them off later.</p>
    <PlatformToggles compact fresh />
  </>,
  <WelcomeDesktop key="desktop" />,
  <WelcomeNotifications key="notify" />,
];

function WelcomeDesktop() {
  const [apps, setApps] = useState(true);
  const [login, setLogin] = useState(true);
  return (
    <>
      <h1 className="welcome-title">Your time outside Chrome.</h1>
      <p className="welcome-lede">It runs on its own whenever the Mac is on. There is no timer to start.</p>
      <div className="welcome-card welcome-switches">
        <Switch checked={apps} onChange={setApps} label="Record which app is in front" description="The app name and minutes. Never window titles, documents or screen contents." />
        <Switch checked={login} onChange={setLogin} label="Open at login" description="Lives in the menu bar, not the Dock." />
      </div>
      <p className="welcome-note">
        <Icon name="lock" size={14} /> No Accessibility or Screen Recording permission is needed.
      </p>
    </>
  );
}

function WelcomeNotifications() {
  const [evening, setEvening] = useState(true);
  const [sunday, setSunday] = useState(true);
  return (
    <>
      <h1 className="welcome-title">One line in the evening?</h1>
      <p className="welcome-lede">Both are optional. Nothing is ever sent for a missed day.</p>
      <div className="welcome-card welcome-switches">
        <Switch checked={evening} onChange={setEvening} label="Evening wrap-up at 21:00" description="Today in one line." />
        <Switch checked={sunday} onChange={setSunday} label="Sunday readout" description="Your week, with one goal you could try." />
      </div>
      {evening && <MacNotification source="app" title="Today" body={notificationsFor('mac').evening.body} time="Preview" />}
      <p className="welcome-note">macOS asks once to allow notifications from NeuralFeed.</p>
    </>
  );
}

/* ---------- Apps in focus sessions ---------- */

/** Distraction apps: hidden during a focus session, back when it ends. Shown first on the Mac app's Limits page. */
export function AppFocusSection() {
  const [rules, setRules] = useState(() => Object.fromEntries(DESKTOP_APPS.map((a) => [a.id, a.rule])) as Record<string, AppRule>);
  const hidden = Object.values(rules).filter((r) => r === 'hide').length;
  return (
    <section className="section" aria-labelledby="apps-title">
      <div className="section-head">
        <div>
          <h2 id="apps-title" className="section-title">
            Apps during the focus timer
          </h2>
          <p className="section-sub">
            {hidden} apps are hidden while the timer runs and their notifications wait. They come back when it ends.
          </p>
        </div>
        <Button icon="plus">Add an app</Button>
      </div>
      <ul className="panel apprules">
        {DESKTOP_APPS.map((a) => (
          <li key={a.id} className="apprule">
            <AppTile id={a.id} name={a.name} size={32} />
            <span className="apprule-main">
              <span className="apprule-name">{a.name}</span>
              <span className="apprule-meta">
                <span className="mode-dot" style={{ background: modeColor(a.mode) }} aria-hidden="true" />
                <span className="apprule-text">
                  {modeLabel(a.mode)} · <span className="num">{minutes(a.minutes)}</span> this week{a.note && <> · {a.note}</>}
                </span>
              </span>
            </span>
            <Segmented
              size="sm"
              label={`${a.name} during focus`}
              value={rules[a.id]!}
              onChange={(v) => setRules((r) => ({ ...r, [a.id]: v as AppRule }))}
              options={[
                { value: 'hide', label: 'Hide' },
                { value: 'allow', label: 'Allow' },
              ]}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
