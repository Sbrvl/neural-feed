import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage, type Today } from './api';
import { dayStart } from './format';

const REFRESH_MS = 5_000;

/** Today's desktop totals, refreshed while the view is visible and on focus. */
export function useToday() {
  const [today, setToday] = useState<Today | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setToday(await api.today(dayStart(new Date())));
      setError(null);
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }, []);

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    // Windows load hidden, so the first read does not wait for visibility.
    const first = window.setTimeout(() => void refresh(), 0);
    const timer = window.setInterval(tick, REFRESH_MS);
    window.addEventListener('focus', tick);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
      window.removeEventListener('focus', tick);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [refresh]);

  /** Runs a command, then refreshes; failures land in `error`. */
  const run = useCallback(
    (action: () => Promise<unknown>) => {
      action().then(refresh, (caught: unknown) => {
        setError(errorMessage(caught));
      });
    },
    [refresh],
  );

  return { today, error, setError, run };
}

/** The current time, ticking every second, for countdowns. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 1_000);
    return () => {
      window.clearInterval(timer);
    };
  }, []);
  return now;
}
