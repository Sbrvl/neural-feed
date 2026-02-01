import { storage } from '@wxt-dev/storage';

/**
 * When the rollup scheduler last rebuilt a day, in session storage, so open dashboards read
 * again after a rebuild without polling the database.
 */
export const rollupsBuiltAt = storage.defineItem<number>('session:rollupsBuiltAt', {
  fallback: 0,
});
