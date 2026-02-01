import type { IconName } from '../icons';

/** The app window's routes. Rust's open_window accepts the same ids (tray.rs ROUTES). */
export const ROUTES = [
  { id: 'today', label: 'Today', icon: 'clock' },
  { id: 'week', label: 'Week', icon: 'week' },
  { id: 'feeds', label: 'Feeds', icon: 'feeds' },
  { id: 'focus', label: 'Focus', icon: 'target' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
] as const satisfies readonly { id: string; label: string; icon: IconName }[];

export type RouteId = (typeof ROUTES)[number]['id'];

/** The route a location hash such as `#/focus` names, or Today. */
export function parseRoute(hash: string): RouteId {
  const id = hash.replace(/^#\/?/, '');
  return ROUTES.find((route) => route.id === id)?.id ?? 'today';
}
