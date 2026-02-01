import { useEffect, type ReactNode } from 'react';
import { Icon, Mark, type IconName } from '../icons';
import { Kbd } from '../primitives/States';
import { href, navigate, useRoute } from './router';

export const NAV: readonly { id: string; label: string; icon: IconName; key: string }[] = [
  { id: 'today', label: 'Today', icon: 'clock', key: '1' },
  { id: 'week', label: 'Week', icon: 'week', key: '2' },
  { id: 'sites', label: 'Sites', icon: 'platforms', key: '3' },
  { id: 'feeds', label: 'Feeds', icon: 'feeds', key: '4' },
  { id: 'limits', label: 'Limits', icon: 'target', key: '5' },
  { id: 'settings', label: 'Settings', icon: 'settings', key: '6' },
];

/** 1 to 6 switch views; ignored while typing or with a modifier held. */
function useNavKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (
        e.target instanceof Element &&
        e.target.closest('input, textarea, select, [contenteditable]')
      )
        return;
      const to = NAV.find((n) => n.key === e.key);
      if (to) navigate(`/${to.id}`);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, []);
}

/** The dashboard frame: sidebar on wide screens, a top bar on narrow ones (D44). */
export function DashboardShell({
  active,
  status,
  children,
}: {
  active: string;
  /** "Recording · in Chrome", or why it isn't. */
  status: string;
  children: ReactNode;
}) {
  useNavKeys();
  // The links carry the week being looked at, so they redraw when the route changes.
  useRoute();
  const brand = (
    <a className="brand" href={href('/today')}>
      <Mark />
      <span className="wordmark">NeuralFeed</span>
    </a>
  );
  return (
    <>
      <a
        className="skip-link"
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('main')?.focus();
        }}
      >
        Skip to content
      </a>
      <div className="shell">
        <aside className="sidebar-col">
          <div className="sidebar">
            {brand}
            <nav aria-label="Dashboard">
              <ul className="nav">
                {NAV.map((n) => (
                  <li key={n.id}>
                    <a
                      className="nav-link"
                      href={href(`/${n.id}`)}
                      aria-current={active === n.id ? 'page' : undefined}
                    >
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
                {status}
              </p>
              <p className="sidebar-privacy">
                <Icon name="lock" size={14} />
                On this device only
              </p>
            </div>
          </div>
        </aside>
        <header className="topbar">
          {brand}
          <nav aria-label="Dashboard, compact" className="topbar-nav">
            {NAV.map((n) => (
              <a
                key={n.id}
                className="topbar-link"
                href={href(`/${n.id}`)}
                aria-current={active === n.id ? 'page' : undefined}
              >
                {n.label}
              </a>
            ))}
          </nav>
        </header>
        <main id="main" tabIndex={-1} className="main">
          {children}
        </main>
      </div>
    </>
  );
}
