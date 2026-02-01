import { lazy, Suspense, useEffect, useState, type ComponentType } from 'react';
import {
  chromeFavicons,
  chromePlaceholder,
  DataSourceProvider,
  FaviconProvider,
  ToastProvider,
  type DataSource,
} from '@neuralfeed/ui';
import {
  DashboardHostProvider,
  DashboardShell,
  PageSkeleton,
  useRoute,
  type DashboardHost,
} from '@neuralfeed/ui/dashboard';
import type { TrackingSettings } from '../../background/scopes';
import { trackingSettings } from '../../background/tracking-item';
import { desktopConnected } from '../../bridge/status';
import { recordingStatus } from './status';
import { useNow } from './useStored';

// Each route is its own chunk, so a page loads only what it shows.
const SCREENS: Readonly<Record<string, ComponentType>> = {
  today: lazy(() => import('@neuralfeed/ui/screens/Today')),
  week: lazy(() => import('@neuralfeed/ui/screens/Week')),
  sites: lazy(() => import('@neuralfeed/ui/screens/Sites')),
  feeds: lazy(() => import('@neuralfeed/ui/screens/Feeds')),
  share: lazy(() => import('@neuralfeed/ui/screens/Share')),
  limits: lazy(() => import('./Limits')),
  settings: lazy(() => import('./Settings')),
};

const origin = browser.runtime.getURL('/');
const favicons = chromeFavicons(origin);
const placeholder = chromePlaceholder(origin);

// Host actions load the settings schema only when used.
const PlatformToggles = lazy(() =>
  import('./PlatformToggles').then((m) => ({ default: m.PlatformToggles })),
);
const host: DashboardHost = {
  platformControls: (
    <Suspense fallback={null}>
      <PlatformToggles />
    </Suspense>
  ),
  excludeSite: async (domain) => {
    await (await import('./platforms')).excludeSite(domain);
  },
  includeSite: async (domain) => {
    await (await import('./platforms')).includeSite(domain);
  },
};

/** The shell's recording line, kept current with the settings and the Mac app link. */
function useStatus(): string {
  const [settings, setSettings] = useState<TrackingSettings | null>(null);
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    void trackingSettings.getValue().then(setSettings);
    void desktopConnected.getValue().then(setConnected);
    const unwatch = [trackingSettings.watch(setSettings), desktopConnected.watch(setConnected)];
    return () => {
      unwatch.forEach((u) => {
        u();
      });
    };
  }, []);
  return recordingStatus(settings, connected, useNow());
}

export function App({ source }: { source: DataSource }) {
  const route = useRoute();
  const id = route.path[0] ?? 'today';
  const Screen = SCREENS[id] ?? SCREENS.today;
  const status = useStatus();
  useEffect(() => {
    if (!SCREENS[id]) window.location.hash = '#/today';
  }, [id]);
  return (
    <DataSourceProvider source={source}>
      <FaviconProvider resolve={favicons} isPlaceholder={placeholder}>
        <ToastProvider>
          <DashboardHostProvider host={host}>
            <DashboardShell active={id === 'share' ? 'week' : id} status={status}>
              <Suspense fallback={<PageSkeleton label="Loading" />}>
                {Screen && <Screen />}
              </Suspense>
            </DashboardShell>
          </DashboardHostProvider>
        </ToastProvider>
      </FaviconProvider>
    </DataSourceProvider>
  );
}
