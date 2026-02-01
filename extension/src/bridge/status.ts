import { storage } from '@wxt-dev/storage';

/**
 * The bridge's state as the dashboard shows it. Kept apart from the bridge itself so pages can
 * read it without loading the connection code.
 */

/** True while the Mac app answers: set when a session gets past `hello`, cleared when one fails. */
export const desktopConnected = storage.defineItem<boolean>('local:desktopConnected', {
  fallback: false,
});
/** When the last full sync with the Mac app ended, in epoch milliseconds. */
export const desktopLastSyncAt = storage.defineItem<number | null>('local:desktopLastSyncAt', {
  fallback: null,
});
/**
 * Set when everything was deleted while the Mac app couldn't be reached: the next connection
 * sends `wipe` before anything else, so the app's older copy is never applied here again.
 */
export const desktopWipePending = storage.defineItem<boolean>('local:desktopWipePending', {
  fallback: false,
});
