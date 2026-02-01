import { useEffect, useState, type ReactNode } from 'react';
import { useRoute, href } from './router';
import { Icon, Mark, type IconName } from './icons';
import { ToastProvider, Kbd } from './ui';
import { TodayView } from './screens/Today';
import { WeekView, type WeekDrill, type ViewState } from './screens/Week';
import { FeedsView, PlatformDetail, FeedDrillView, isFeedDrill } from './screens/Feeds';
import { SitesView } from './screens/Sites';
import { SettingsView } from './screens/Settings';
import { PopupBoard } from './screens/Popup';
import { Onboarding } from './screens/Onboarding';
import { NudgeBoard } from './screens/Nudge';
import { ShareBoard, ShareCardOnly } from './screens/Share';
import { SystemBoard } from './screens/System';
import { IndexBoard } from './screens/Index';
import { FocusView, BlockPage, BlockBoard } from './screens/Focus';
import { NotificationsBoard } from './screens/Notifications';
import { MacWindow, MenuBarBoard, MacNotificationsBoard, MacWelcome, AppFocusSection, AppIconBoard } from './mac/Mac';
import { MacSettings } from './mac/MacSettings';
import { ScopeProvider } from './scope';

type Theme = 'system' | 'light' | 'dark';

function useTheme(param: string | null): [Theme, (t: Theme) => void] {
  const [stored, setStored] = useState<Theme>(() => (localStorage.getItem('nf-theme') as Theme | null) ?? 'system');
  const theme: Theme = param === 'light' || param === 'dark' ? param : stored;
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', theme);
  }, [theme]);
  return [
    theme,
    (t) => {
      localStorage.setItem('nf-theme', t);
      setStored(t);
    },
  ];
}

export function App() {
  const route = useRoute();
  const [theme, setTheme] = useTheme(route.query.get('theme'));
  const capture = route.query.has('capture');
  const [section = '', sub = '', third = ''] = route.path;
  const state = (route.query.get('state') ?? 'normal') as ViewState;
  // With the Mac app connected, the extension's dashboard shows the Mac's whole-day numbers, labelled so.
  const macConnected = route.query.has('mac-connected');

  useEffect(() => {
    document.documentElement.toggleAttribute('data-capture', capture);
  }, [capture]);

  // Keyboard: 1 to 5 switch dashboard views; ignored while typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable]')) return;
      const to = NAV.find((n) => n.key === e.key);
      if (to) window.location.hash = href('/' + to.id).slice(1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  let page: ReactNode = dashboardView(section, sub, state);
  let shell: 'dashboard' | 'stage' | 'bare' = 'dashboard';
  switch (section) {
    case 'today':
    case 'week':
    case 'sites':
    case 'feeds':
    case 'settings':
    case 'focus':
      break;
    case 'mac':
      shell = 'bare';
      // Every Mac board, desktop or not, takes the Mac layer: system type and the system accent.
      page = <div className="platform-mac">{macView(sub, third, state)}</div>;
      break;
    case 'block':
      if (sub) {
        shell = 'bare';
        page = <BlockPage variant={sub === 'reels' ? 'reels' : 'site'} />;
      } else {
        shell = 'stage';
        page = <BlockBoard />;
      }
      break;
    case 'notifications':
      shell = 'stage';
      page = <NotificationsBoard />;
      break;
    case 'popup':
      shell = 'stage';
      page = <PopupBoard />;
      break;
    case 'onboarding':
      shell = 'stage';
      page = <Onboarding step={Number(sub) || 1} />;
      break;
    case 'nudge':
      shell = 'stage';
      page = <NudgeBoard />;
      break;
    case 'share':
      if (sub === 'card') {
        shell = 'bare';
        page = <ShareCardOnly format={third === 'portrait' ? 'portrait' : 'landscape'} showTopics={route.query.has('topics')} />;
      } else {
        page = <ShareBoard />;
      }
      break;
    case 'system':
      shell = 'stage';
      page = <SystemBoard />;
      break;
    default:
      shell = 'stage';
      page = <IndexBoard />;
  }

  const view = (
    <div className="view-enter" key={route.path.join('/') + (route.query.get('state') ?? '')}>
      {page}
    </div>
  );

  return (
    <ToastProvider>
      <a className="skip-link" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>
        Skip to content
      </a>
      {shell === 'dashboard' && (
        <DashboardShell active={section} macConnected={macConnected}>
          <ScopeProvider value={macConnected ? 'mac' : 'browser'}>{view}</ScopeProvider>
        </DashboardShell>
      )}
      {shell === 'stage' && (
        <main id="main" tabIndex={-1} className="stage">
          {view}
        </main>
      )}
      {shell === 'bare' && page}
      {!capture && shell !== 'bare' && <ProtoBar theme={theme} setTheme={setTheme} />}
    </ToastProvider>
  );
}

/** The shared dashboard views: the same components render in the extension page and the Mac window. */
function dashboardView(section: string, sub: string, state: ViewState, mac = false): ReactNode {
  switch (section) {
    case 'today':
      return <TodayView state={state} />;
    case 'week':
      return sub === '50' ? <WeekView drill={null} state={state} past /> : <WeekView drill={(sub || null) as WeekDrill | null} state={state} />;
    case 'sites':
      return <SitesView />;
    case 'feeds':
      return !sub ? <FeedsView /> : isFeedDrill(sub) ? <FeedDrillView id={sub} /> : <PlatformDetail id={sub} />;
    case 'settings':
      return <SettingsView />;
    case 'focus':
      return <FocusView apps={mac ? <AppFocusSection /> : undefined} />;
    default:
      return null;
  }
}

/** #/mac/<view>: the Mac app (D44). Dashboard views sit inside the app window. */
function macView(sub: string, third: string, state: ViewState): ReactNode {
  switch (sub) {
    case 'menubar':
      return <MenuBarBoard />;
    case 'notifications':
      return <MacNotificationsBoard />;
    case 'icon':
      return <AppIconBoard />;
    case 'welcome':
      return <MacWelcome step={Number(third) || 1} />;
    case 'settings':
      return <MacSettings pane={third} />;
    default: {
      const view = sub || 'today';
      return (
        <MacWindow active={view} period={view === 'week' && third === '50' ? 'week-50' : undefined}>
          {dashboardView(view, third, state, true)}
        </MacWindow>
      );
    }
  }
}

const NAV: { id: string; label: string; icon: IconName; key: string }[] = [
  { id: 'today', label: 'Today', icon: 'clock', key: '1' },
  { id: 'week', label: 'Week', icon: 'week', key: '2' },
  { id: 'sites', label: 'Sites', icon: 'platforms', key: '3' },
  { id: 'feeds', label: 'Feeds', icon: 'feeds', key: '4' },
  { id: 'focus', label: 'Limits', icon: 'target', key: '5' },
  { id: 'settings', label: 'Settings', icon: 'settings', key: '6' },
];

function DashboardShell({ active, macConnected, children }: { active: string; macConnected: boolean; children: ReactNode }) {
  return (
    <div className="shell">
      <aside className="sidebar-col">
        <div className="sidebar">
        <a className="brand" href={href('/week')}>
          <Mark />
          <span className="wordmark">NeuralFeed</span>
        </a>
        <nav aria-label="Dashboard">
          <ul className="nav">
            {NAV.map((n) => (
              <li key={n.id}>
                <a className="nav-link" href={href('/' + n.id)} aria-current={active === n.id ? 'page' : undefined}>
                  <Icon name={n.icon} />
                  <span>{n.label}</span>
                  <Kbd>{n.key}</Kbd>
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="sidebar-foot">
          <p className="sidebar-status">
            <span className="live-dot" aria-hidden="true" />
            {macConnected ? 'Recording · whole Mac' : 'Recording · in Chrome'}
          </p>
          <p className="sidebar-privacy">
            <Icon name="lock" size={14} />
            On this device only
          </p>
        </div>
        </div>
      </aside>
      <header className="topbar">
        <a className="brand" href={href('/week')}>
          <Mark />
          <span className="wordmark">NeuralFeed</span>
        </a>
        <nav aria-label="Dashboard" className="topbar-nav">
          {NAV.map((n) => (
            <a key={n.id} className="topbar-link" href={href('/' + n.id)} aria-current={active === n.id ? 'page' : undefined}>
              {n.label}
            </a>
          ))}
        </nav>
      </header>
      <main id="main" tabIndex={-1} className="main">
        {children}
      </main>
    </div>
  );
}

/** Prototype-only controls: screen index and theme. Hidden in captures. */
function ProtoBar({ theme, setTheme }: { theme: Theme; setTheme: (t: Theme) => void }) {
  const next: Record<Theme, Theme> = { system: 'light', light: 'dark', dark: 'system' };
  return (
    <div className="protobar" role="toolbar" aria-label="Prototype controls">
      <a href={href('/')} className="protobar-btn">
        All screens
      </a>
      <button type="button" className="protobar-btn" onClick={() => setTheme(next[theme])} aria-label={`Theme: ${theme}. Switch to ${next[theme]}`}>
        <Icon name={theme === 'dark' ? 'moon' : 'sun'} size={14} />
        {theme === 'system' ? 'System' : theme === 'light' ? 'Light' : 'Dark'}
      </button>
    </div>
  );
}
