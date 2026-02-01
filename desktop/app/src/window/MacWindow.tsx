import { lazy, Suspense, useEffect, useState, type ComponentType } from 'react';
import { DataSourceProvider, Icon, ToastProvider, type DataSource } from '@neuralfeed/ui';
import { DashboardHostProvider, href, PageSkeleton, useRoute } from '@neuralfeed/ui/dashboard';
import { api, type Status } from '../api';
import { AppIcon } from '../AppIcon';
import { ChromeStatus } from '../ChromeStatus';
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

/** What only the app can draw in the shared screens: apps by their own icons. */
const HOST = {
  appIcon: (bundleId: string, size: 20 | 24 | 32) => <AppIcon bundleId={bundleId} size={size} />,
};

/** How often the sidebar reads again without a change, so "synced N min ago" stays true. */
const STATUS_REFRESH_MS = 60_000;

/** The sidebar's recording and Chrome lines, kept current with the recorder. */
function useStatus(): { status: Status; now: number } | null {
  const [state, setState] = useState<{ status: Status; now: number } | null>(null);
  useEffect(() => {
    let live = true;
    const read = () => {
      void api.status().then((status) => {
        if (live) setState({ status, now: Date.now() });
      });
    };
    read();
    const tick = setInterval(read, STATUS_REFRESH_MS);
    const unlisten = listen(CHANGED, read);
    return () => {
      live = false;
      clearInterval(tick);
      void unlisten.then((stop) => {
        stop();
      });
    };
  }, []);
  return state;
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
  const state = useStatus();
  return (
    <DataSourceProvider source={source}>
      <ToastProvider>
        <DashboardHostProvider host={HOST}>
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
              <div className="macwin-status">
                <p className="macwin-recording">
                  <span className="live-dot" aria-hidden="true" />
                  <span>
                    {statusLine(state?.status ?? null)}
                    <small>On this Mac</small>
                  </span>
                </p>
                {state && <ChromeStatus seenAt={state.status.extensionSeenAt} now={state.now} />}
              </div>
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
