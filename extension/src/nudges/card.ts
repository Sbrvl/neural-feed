import { z } from 'zod';

export const CardAnswerSchema = z.enum(['done', 'snooze', 'dismiss']);
export type CardAnswer = z.infer<typeof CardAnswerSchema>;

/** The key of the message a card sends back with its answer, holding the nonce it was shown with. */
export const CARD_MESSAGE = 'neuralfeedNudgeCard';
export const CardAnswerMessageSchema = z.object({
  [CARD_MESSAGE]: z.string().min(1).max(64),
  answer: CardAnswerSchema,
});

/**
 * The in-page reminder card. Injected with chrome.scripting.executeScript, so it must be
 * self-contained: no imports, no closures. A closed shadow root keeps the page's CSS out and the
 * page's scripts away from the text. It never takes focus or blocks the page; it is announced
 * politely, answered by Done, Snooze 30 min, Dismiss or Escape, and only fades in when the user
 * allows motion. The answer goes back to the background by message, with the nonce, so it
 * survives a service worker restart; it returns true once shown.
 */
export function showNudgeCard(
  header: string,
  title: string,
  body: string,
  nonce: string,
  allowedHosts: readonly string[],
): boolean {
  // The tab may have moved on since the background checked it: show nothing on another site.
  if (!allowedHosts.includes(location.hostname)) return false;
  const HOST_ID = 'neuralfeed-nudge-card';
  document.getElementById(HOST_ID)?.remove();
  // A custom element with inline !important styles, so page CSS such as `div { display: none }`
  // can't hide or move it.
  const host = document.createElement('neuralfeed-nudge');
  host.id = HOST_ID;
  host.style.cssText = [
    'all: initial !important',
    'display: block !important',
    'position: fixed !important',
    'right: 16px !important',
    'bottom: 16px !important',
    'z-index: 2147483647 !important',
  ].join('; ');
  const root = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = `
    aside {
      box-sizing: border-box; width: min(320px, calc(100vw - 32px)); padding: 12px 16px 16px;
      border: 1px solid #e3dfd7; border-radius: 12px; background: #fbfaf7; color: #1c1b19;
      font: 400 13px/1.4 system-ui, sans-serif; box-shadow: 0 8px 24px rgb(0 0 0 / 0.12);
    }
    header { display: flex; align-items: center; gap: 8px; color: #5f5b54; font-size: 12px; }
    header span { flex: 1; }
    p { margin: 8px 0 0; }
    .title { font-size: 15px; font-weight: 590; }
    .actions { display: flex; gap: 8px; margin-top: 12px; }
    button {
      font: inherit; color: inherit; cursor: pointer; border-radius: 6px;
      border: 1px solid #8a857c; background: transparent; padding: 6px 12px; min-height: 32px;
    }
    .actions button { flex: 1; }
    .close { border: 0; padding: 4px 8px; min-height: 24px; font-size: 15px; line-height: 1; }
    button:focus-visible { outline: 2px solid #4f46e5; outline-offset: 2px; }
    @media (prefers-color-scheme: dark) {
      aside { background: #1c1b19; color: #f1eee7; border-color: #3a3833; }
      header { color: #b5b0a6; }
      button:focus-visible { outline-color: #8c97f0; }
    }
    @media (prefers-reduced-motion: no-preference) {
      aside { animation: nf-in 240ms cubic-bezier(0.23, 1, 0.32, 1); }
      @keyframes nf-in { from { opacity: 0; transform: translateY(8px); } }
    }
  `;
  const card = document.createElement('aside');
  card.setAttribute('role', 'status');
  card.setAttribute('aria-live', 'polite');
  card.setAttribute('aria-label', 'NeuralFeed reminder');
  const head = document.createElement('header');
  const label = document.createElement('span');
  label.textContent = header;
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'close';
  close.setAttribute('aria-label', 'Dismiss');
  close.textContent = '×';
  head.append(label, close);
  const titleLine = document.createElement('p');
  titleLine.className = 'title';
  titleLine.textContent = title;
  card.append(head, titleLine);
  if (body !== '') {
    const bodyLine = document.createElement('p');
    bodyLine.textContent = body;
    card.append(bodyLine);
  }
  const actions = document.createElement('div');
  actions.className = 'actions';
  const done = document.createElement('button');
  done.type = 'button';
  done.textContent = 'Done';
  const snooze = document.createElement('button');
  snooze.type = 'button';
  snooze.textContent = 'Snooze 30 min';
  actions.append(done, snooze);
  card.append(actions);
  root.append(style, card);
  document.documentElement.append(host);
  const onKey = (event: KeyboardEvent) => {
    // A newer card replaced this one: stop listening, say nothing.
    if (!host.isConnected) document.removeEventListener('keydown', onKey, true);
    else if (event.key === 'Escape') answer('dismiss')();
  };
  const answer = (value: CardAnswer) => () => {
    host.remove();
    document.removeEventListener('keydown', onKey, true);
    // The message key is CARD_MESSAGE; an injected function can't import it.
    chrome.runtime
      .sendMessage({ neuralfeedNudgeCard: nonce, answer: value })
      .catch((error: unknown) => {
        console.warn('NeuralFeed could not send the reminder answer', error);
      });
  };
  done.addEventListener('click', answer('done'));
  snooze.addEventListener('click', answer('snooze'));
  close.addEventListener('click', answer('dismiss'));
  // Escape works wherever focus is, without the card ever taking it.
  document.addEventListener('keydown', onKey, true);
  return true;
}

/** Where a card goes: the document the background checked, and the hosts it may be shown on. */
export interface CardTarget {
  tabId: number;
  documentId: string;
  allowedHosts: readonly string[];
}

/** Shows the card in a document; resolves once it is on the page and rejects when it can't be. */
export async function showCardInTab(
  target: CardTarget,
  copy: { header: string; title: string; body: string },
  nonce: string,
): Promise<void> {
  const [injection] = await browser.scripting.executeScript({
    // A document id, not only the tab: a navigation since the check makes injection fail.
    target: { tabId: target.tabId, documentIds: [target.documentId] },
    func: showNudgeCard,
    args: [copy.header, copy.title, copy.body, nonce, [...target.allowedHosts]],
  });
  if (injection?.result !== true) throw new Error('The reminder card was not shown');
}
