import { useSyncExternalStore } from 'react';

/** Hash routes, e.g. "#/week/hours?state=first-week". The prototype needs no history API. */
export interface Route {
  path: string[];
  query: URLSearchParams;
}

function read(): Route {
  const raw = window.location.hash.replace(/^#/, '') || '/';
  const [path = '/', search = ''] = raw.split('?');
  return { path: path.split('/').filter(Boolean), query: new URLSearchParams(search) };
}

let current = read();
const listeners = new Set<() => void>();
window.addEventListener('hashchange', () => {
  current = read();
  listeners.forEach((l) => l());
});

export function useRoute(): Route {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}

/** Builds an href that keeps prototype-wide parameters (theme, capture) across navigation. */
export function href(path: string): string {
  const keep = new URLSearchParams();
  for (const key of ['theme', 'capture', 'mac-connected']) {
    const v = current.query.get(key);
    if (v) keep.set(key, v);
  }
  let [p = '', own = ''] = path.split('?');
  // Inside the Mac app a dashboard link stays in the app window instead of leaving for the web page.
  if (current.path[0] === 'mac' && /^\/(today|week|sites|feeds|focus|settings)(\/|$)/.test(p)) p = '/mac' + p;
  new URLSearchParams(own).forEach((v, k) => keep.set(k, v));
  const qs = keep.toString();
  return '#' + p + (qs ? '?' + qs : '');
}

export function navigate(path: string): void {
  window.location.hash = href(path).slice(1);
}

/** True for screenshot runs (?capture): motion starts at its end state. Read from the URL so it holds on first render. */
export const isCapture = () => typeof window !== 'undefined' && /[?&]capture\b/.test(window.location.hash);
