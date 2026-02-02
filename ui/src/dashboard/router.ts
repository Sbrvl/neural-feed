import { useSyncExternalStore } from 'react';

/** A hash route such as `#/week/modes?w=2026-12-07`: extension pages have no server to route. */
export interface Route {
  path: string[];
  query: URLSearchParams;
}

function read(): Route {
  const raw = window.location.hash.replace(/^#/, '') || '/';
  const [path = '/', search = ''] = raw.split('?');
  return { path: path.split('/').filter(Boolean), query: new URLSearchParams(search) };
}

let current: Route | null = null;
const listeners = new Set<() => void>();

function snapshot(): Route {
  current ??= read();
  return current;
}

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) {
    // The hash may have changed while nothing listened.
    current = read();
    window.addEventListener('hashchange', onHashChange);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener('hashchange', onHashChange);
  };
}

function onHashChange(): void {
  current = read();
  listeners.forEach((listener) => {
    listener();
  });
}

export function useRoute(): Route {
  return useSyncExternalStore(subscribe, snapshot);
}

/** The href of a route; `w`, the week being looked at, carries over unless the path sets its own. */
export function href(path: string): string {
  const [p = '/', own = ''] = path.split('?');
  const query = new URLSearchParams();
  const week = snapshot().query.get('w');
  if (week) query.set('w', week);
  new URLSearchParams(own).forEach((value, key) => {
    query.set(key, value);
  });
  const qs = query.toString();
  return `#${p}${qs ? `?${qs}` : ''}`;
}

export function navigate(path: string): void {
  window.location.hash = href(path).slice(1);
}
