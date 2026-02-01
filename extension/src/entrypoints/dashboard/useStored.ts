import { useEffect, useState } from 'react';
import { isDomain } from '@neuralfeed/core/constants';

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

/**
 * Whether a typed domain can take a rule: a domain name that is registrable, not a subdomain.
 * The public suffix list behind the second check loads once a form needs it.
 */
export function useRuleDomainCheck(): (domain: string) => boolean {
  const [registrable, setRegistrable] = useState<((domain: string) => boolean) | null>(null);
  useEffect(() => {
    import('@neuralfeed/core/hosts').then(
      ({ isRegistrableDomain }) => {
        setRegistrable(() => isRegistrableDomain);
      },
      (error: unknown) => {
        console.error('NeuralFeed could not load the domain check', error);
      },
    );
  }, []);
  return (domain) => isDomain(domain) && registrable !== null && registrable(domain);
}
