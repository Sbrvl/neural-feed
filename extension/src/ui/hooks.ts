import { useEffect, useState } from 'react';
import type { WxtStorageItem } from '@wxt-dev/storage';

/** The current value of a storage item, kept in sync with changes from any page. */
export function useStored<T>(item: WxtStorageItem<T, Record<string, unknown>>): T | undefined {
  const [value, setValue] = useState<T>();
  useEffect(() => {
    void item.getValue().then(setValue);
    return item.watch(setValue);
  }, [item]);
  return value;
}
