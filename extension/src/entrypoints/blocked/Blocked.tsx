import { useEffect, useState } from 'react';
import { dayKey } from '@neuralfeed/core/time';
import { pageNonce, parseBlockPage, type BlockTarget } from '../../focus/block-page';
import { nonceItem, overrideCountsItem } from '../../focus/items';
import { useStored } from '../../ui/hooks';
import { Notice } from '../../ui/Notice';

/** The pause before "Open for 5 minutes" can be pressed (D40). */
export const PAUSE_SECONDS = 5;

export interface BlockedActions {
  openForFiveMinutes(target: BlockTarget): Promise<void>;
  closeTab(): Promise<void>;
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/** The rule in one calm sentence. */
export function headline(target: BlockTarget | null): string {
  if (target === null) return 'This page is paused.';
  if (target.type === 'feature') return target.feature.message;
  const { domain, reason } = target;
  switch (reason.kind) {
    case 'block':
      return `You blocked ${domain}.`;
    case 'focus':
      return `${domain} is blocked until ${formatTime(reason.until)}, when your focus session ends.`;
    case 'schedule':
      return `${domain} is blocked until ${reason.until}.`;
    case 'limit':
      return `You set a ${reason.dailyMinutes}-minute daily limit for ${domain}.`;
  }
}

function useReducedMotion(): boolean {
  const [reduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  return reduced;
}

export function Blocked({ search, actions }: { search: string; actions: BlockedActions }) {
  const [target] = useState(() => parseBlockPage(search));
  const [secondsLeft, setSecondsLeft] = useState(PAUSE_SECONDS);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const reducedMotion = useReducedMotion();
  const counts = useStored(overrideCountsItem);
  const storedNonce = useStored(nonceItem);
  // Only a page the extension's redirect opened may record an override.
  const redirected =
    storedNonce !== undefined && storedNonce !== '' && pageNonce(search) === storedNonce;
  const [framed] = useState(() => window.top !== window.self);
  const [today] = useState(() =>
    dayKey(Date.now(), Intl.DateTimeFormat().resolvedOptions().timeZone),
  );
  const opensToday = counts?.[today] ?? 0;

  useEffect(() => {
    if (secondsLeft === 0) return;
    const timer = setTimeout(() => {
      setSecondsLeft((s) => s - 1);
    }, 1_000);
    return () => {
      clearTimeout(timer);
    };
  }, [secondsLeft]);

  const run = (action: () => Promise<void>, failure: string) => {
    setBusy(true);
    setProblem(null);
    action().catch((error: unknown) => {
      console.error(failure, error);
      setProblem(failure);
      setBusy(false);
    });
  };

  // Inside a frame another site could dress the page up; show nothing and record nothing.
  if (framed) return null;

  return (
    <main className="blocked">
      <h1 className="blocked-title">{headline(target)}</h1>
      <p className="blocked-hint">Take a breath. You can still open it for 5 minutes.</p>
      {target?.type === 'feature' && target.feature.stillOpen.length > 0 && (
        <nav className="blocked-still" aria-labelledby="blocked-still-label">
          <span id="blocked-still-label" className="blocked-still-label">
            Still open:
          </span>
          {target.feature.stillOpen.map(({ label, url }) => (
            <a key={url} className="button" href={url}>
              {label}
            </a>
          ))}
        </nav>
      )}
      {opensToday > 0 && (
        <p className="blocked-count">
          Opened {opensToday} {opensToday === 1 ? 'time' : 'times'} today.
        </p>
      )}
      {target !== null && redirected && !reducedMotion && secondsLeft > 0 && (
        <div className="blocked-pause" aria-hidden="true">
          <div className="blocked-pause-bar" />
        </div>
      )}
      <div className="blocked-actions">
        <button
          type="button"
          className="button button-primary"
          disabled={busy}
          onClick={() => {
            run(() => actions.closeTab(), 'The tab did not close. Close it from the tab strip.');
          }}
        >
          Close tab
        </button>
        {target !== null && redirected && (
          <button
            type="button"
            className="button"
            disabled={secondsLeft > 0 || busy}
            aria-describedby="blocked-wait"
            onClick={() => {
              run(() => actions.openForFiveMinutes(target), 'The page did not open. Try again.');
            }}
          >
            Open for 5 minutes
          </button>
        )}
      </div>
      {target !== null && redirected && (
        <p id="blocked-wait" className="blocked-wait">
          {secondsLeft > 0 ? `Available in ${secondsLeft} s` : 'Available now'}
        </p>
      )}
      {problem !== null && <Notice ok={false}>{problem}</Notice>}
    </main>
  );
}
