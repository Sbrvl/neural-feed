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

/** "Recording · in Chrome", or until when it is paused. */
function useStatus(): string {
  const [settings, setSettings] = useState<TrackingSettings | null>(null);
  useEffect(() => {
    void trackingSettings.getValue().then(setSettings);
    return trackingSettings.watch(setSettings);
  }, []);
  const now = useNow();
  const until = settings?.pausedUntil;
  if (until && until > now)
    return `Paused until ${new Date(until).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
  return 'Recording · in Chrome';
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
