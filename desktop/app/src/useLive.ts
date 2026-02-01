import { useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { errorMessage } from './api';
import { CHANGED } from './source';

/** Reads a command's value, again on every change event. */
export function useLive<T>(read: () => Promise<T>): { value: T | undefined; error: string | null } {
  const [value, setValue] = useState<T>();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const load = () => {
      read().then(
        (next) => {
          if (live) setValue(next);
        },
        (caught: unknown) => {
          if (live) setError(errorMessage(caught));
        },
      );
    };
    load();
    const unlisten = listen(CHANGED, load);
    return () => {
      live = false;
      void unlisten.then((stop) => {
        stop();
      });
    };
  }, [read]);
  return { value, error };
}
