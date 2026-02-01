import type { IconName } from '@neuralfeed/ui';

/** The window's routes. Rust's open_window accepts the same ids (windows.rs ROUTES). */
export const ROUTES = [
  { id: 'today', label: 'Today', icon: 'clock' },
  { id: 'week', label: 'Week', icon: 'week' },
  { id: 'sites', label: 'Sites and apps', icon: 'platforms' },
  { id: 'feeds', label: 'Feeds', icon: 'feeds' },
  { id: 'limits', label: 'Limits', icon: 'target' },
] as const satisfies readonly { id: string; label: string; icon: IconName }[];

export type RouteId = (typeof ROUTES)[number]['id'];

/** The route a path's first part names, or Today. */
export function routeOf(first: string | undefined): RouteId {
  return ROUTES.find((route) => route.id === first)?.id ?? 'today';
}
