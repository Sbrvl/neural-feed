import { lazy, Suspense, useEffect, useState, type ComponentType } from 'react';
import { DataSourceProvider, Icon, ToastProvider, type DataSource } from '@neuralfeed/ui';
import { DashboardHostProvider, href, PageSkeleton, useRoute } from '@neuralfeed/ui/dashboard';
import { api, type Status } from '../api';
import { CHANGED } from '../source';
import { listen } from '@tauri-apps/api/event';
import { ROUTES, routeOf, type RouteId } from './routes';

// Each route is its own chunk, so the window loads only what it shows.
const SCREENS: Readonly<Record<RouteId | 'share', ComponentType>> = {
  today: lazy(() => import('@neuralfeed/ui/screens/Today')),
  week: lazy(() => import('@neuralfeed/ui/screens/Week')),
  sites: lazy(() => import('@neuralfeed/ui/screens/Sites')),
  feeds: lazy(() => import('@neuralfeed/ui/screens/Feeds')),
  share: lazy(() => import('@neuralfeed/ui/screens/Share')),
  limits: lazy(() => import('./Limits')),
};

/** The sidebar's recording line, kept current with the recorder. */
function useStatus(): Status | null {
  const [status, setStatus] = useState<Status | null>(null);
  useEffect(() => {
    let live = true;
    const read = () => {
      void api.status().then((next) => {
        if (live) setStatus(next);
      });
    };
    read();
    const unlisten = listen(CHANGED, read);
    return () => {
      live = false;
      void unlisten.then((stop) => {
        stop();
      });
    };
  }, []);
  return status;
}

function statusLine(status: Status | null): string {
  if (status === null) return '';
  if (!status.recording) return 'Not recording';
  if (status.pausedUntil !== null) return 'Paused';
  return 'Recording';
}

/**
 * The app window: a hidden title bar with the traffic lights inset into a translucent sidebar,
 * the shared dashboard screens on the right, scoped to the whole Mac.
 */
export function MacWindow({ source }: { source: DataSource }) {
  const route = useRoute();
  const first = route.path[0];
  const id = first === 'share' ? 'share' : routeOf(first);
  const active = id === 'share' ? 'week' : id;
  const Screen = SCREENS[id];
  const status = useStatus();
  return (
    <DataSourceProvider source={source}>
      <ToastProvider>
        <DashboardHostProvider host={{}}>
          <div className="macwin">
            <aside className="macwin-sidebar" data-tauri-drag-region>
              <nav aria-label="NeuralFeed">
                <ul className="macnav">
                  {ROUTES.map((n) => (
                    <li key={n.id}>
                      <a
                        className="macnav-link"
                        href={href(`/${n.id}`)}
                        aria-current={active === n.id ? 'page' : undefined}
                      >
                        <Icon name={n.icon} />
                        {n.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </nav>
              <p className="macwin-status">
                <span className="live-dot" aria-hidden="true" />
                <span>
                  {statusLine(status)}
                  <small>On this Mac</small>
                </span>
              </p>
            </aside>
            <main id="main" tabIndex={-1} className="main macwin-main">
              <Suspense fallback={<PageSkeleton label="Loading" />}>
                <Screen />
              </Suspense>
            </main>
          </div>
        </DashboardHostProvider>
      </ToastProvider>
    </DataSourceProvider>
  );
}
