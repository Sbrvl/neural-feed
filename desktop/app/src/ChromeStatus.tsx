import { api } from './api';

/** The extension syncs every 2 minutes while Chrome runs; quiet for longer means it isn't. */
export const CONNECTED_WITHIN_MS = 10 * 60_000;

/** "just now", "4 min ago", "3 h ago" or "2 days ago". */
export function ago(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${String(minutes)} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${String(hours)} h ago`;
  const days = Math.floor(hours / 24);
  return `${String(days)} ${days === 1 ? 'day' : 'days'} ago`;
}

/** Whether Chrome synced lately, from when the extension last said hello. */
export function chromeLink(seenAt: number | null, now: number) {
  const connected = seenAt !== null && now - seenAt < CONNECTED_WITHIN_MS;
  return {
    connected,
    text: connected ? `Chrome connected · synced ${ago(now - seenAt)}` : 'Chrome not connected',
    detail:
      seenAt === null
        ? 'Add the extension to count sites.'
        : connected
          ? null
          : `Last synced ${ago(now - seenAt)}. Open Chrome to sync.`,
  };
}

/** The Chrome link in one line, with the way to fix it when it is down: Settings, Chrome. */
export function ChromeStatus({ seenAt, now }: { seenAt: number | null; now: number }) {
  const link = chromeLink(seenAt, now);
  return (
    <p className={`chrome-status${link.connected ? ' is-connected' : ''}`}>
      <span>
        {link.text}
        {link.detail && <small>{link.detail}</small>}
      </span>
      {!link.connected && (
        <button
          type="button"
          className="text-btn"
          onClick={() => {
            void api.openSettings('chrome');
          }}
        >
          {seenAt === null ? 'Set up' : 'Fix'}
        </button>
      )}
    </p>
  );
}
