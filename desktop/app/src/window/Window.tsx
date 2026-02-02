import { useEffect, useState } from 'react';
import { Icon, Mark } from '../icons';
import { useToday } from '../useToday';
import { FocusPage } from './FocusPage';
import { Placeholder } from './Placeholder';
import { parseRoute, ROUTES, type RouteId } from './routes';
import { SettingsPage } from './SettingsPage';
import { TodayPage } from './TodayPage';

function useRoute(): RouteId {
  const [route, setRoute] = useState(() => parseRoute(location.hash));
  useEffect(() => {
    const onHash = () => {
      setRoute(parseRoute(location.hash));
    };
    window.addEventListener('hashchange', onHash);
    return () => {
      window.removeEventListener('hashchange', onHash);
    };
  }, []);
  return route;
}

/** The full app window: a sidebar and one page per route. Pages fill in with the shared ui/. */
export function Window() {
  const route = useRoute();
  const { today, error, setError, run } = useToday();

  return (
    <div className="shell">
      <nav className="sidebar" aria-label="NeuralFeed">
        <div className="sidebar-drag" data-tauri-drag-region />
        <span className="brand">
          <Mark size={20} />
          <span className="brand-name">NeuralFeed</span>
        </span>
        <ul className="nav">
          {ROUTES.map((item) => (
            <li key={item.id}>
              <a
                href={`#/${item.id}`}
                className="nav-item"
                aria-current={route === item.id ? 'page' : undefined}
              >
                <Icon name={item.icon} />
                {item.label}
              </a>
            </li>
          ))}
        </ul>
        <div className="sidebar-foot">
          <p>
            <span
              className={today?.pausedUntil == null ? 'status-dot' : 'status-dot status-dot-off'}
              aria-hidden="true"
            />
            {today?.pausedUntil == null ? 'Recording this Mac' : 'Paused'}
          </p>
          <p>
            <Icon name="lock" size={12} />
            On this device only
          </p>
        </div>
      </nav>

      <main className="content">
        <div className="content-drag" data-tauri-drag-region />
        {error !== null && (
          <p className="notice" role="alert">
            <Icon name="warning" />
            <span>{error}</span>
          </p>
        )}
        <div className="page view-enter" key={route}>
          {route === 'today' && <TodayPage today={today} />}
          {route === 'week' && (
            <Placeholder
              title="Week"
              icon="week"
              lead="Seven days side by side: active share, focus blocks and where the time went."
              detail="It arrives with the shared interface package, which this window and the extension dashboard will both use."
            />
          )}
          {route === 'feeds' && (
            <Placeholder
              title="Feeds"
              icon="feeds"
              lead="Time on YouTube, TikTok, Instagram, LinkedIn, X and Reddit, and how much of it was chosen for you."
              detail="Feed numbers come from the Chrome extension. Connect it in Settings, and they appear here with the shared interface package."
            />
          )}
          {route === 'focus' && <FocusPage today={today} run={run} onError={setError} />}
          {route === 'settings' && <SettingsPage onError={setError} />}
        </div>
      </main>
    </div>
  );
}
