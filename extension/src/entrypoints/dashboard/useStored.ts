import { useEffect, useState } from 'react';

interface StoredItem<T> {
  getValue(): Promise<T>;
  watch(cb: (value: T) => void): () => void;
}

/** A stored item's value, kept current as other pages and the background change it. */
export function useStored<T>(item: StoredItem<T>, initial: T): T {
  const [value, setValue] = useState(initial);
  useEffect(() => {
    const run = { live: true };
    void item.getValue().then((v) => {
      if (run.live) setValue(v);
    });
    const unwatch = item.watch(setValue);
    return () => {
      run.live = false;
      unwatch();
    };
  }, [item]);
  return value;
}

/** The current time, read again every `everyMs`. */
export function useNow(everyMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => {
      setNow(Date.now());
    }, everyMs);
    return () => {
      window.clearInterval(id);
    };
  }, [everyMs]);
  return now;
}
