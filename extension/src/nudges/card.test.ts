// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { CardAnswerMessageSchema, showCardInTab, showNudgeCard } from './card';

/** The card's closed shadow root, captured as it is attached. */
function captureRoot() {
  const attach = Element.prototype.attachShadow;
  const roots: ShadowRoot[] = [];
  vi.spyOn(Element.prototype, 'attachShadow').mockImplementation(function (
    this: Element,
    init: ShadowRootInit,
  ) {
    const root = attach.call(this, init);
    roots.push(root);
    return root;
  });
  return () => {
    const root = roots.at(-1);
    if (root === undefined) throw new Error('no card');
    return root;
  };
}

const button = (root: ShadowRoot, name: string) => {
  const found = [...root.querySelectorAll('button')].find(
    (b) => b.textContent === name || b.getAttribute('aria-label') === name,
  );
  if (found === undefined) throw new Error(`no ${name} button`);
  return found;
};

let sendMessage: ReturnType<typeof vi.fn<(message: unknown) => Promise<void>>>;

beforeEach(() => {
  sendMessage = vi.fn(() => Promise.resolve());
  vi.stubGlobal('chrome', { runtime: { sendMessage } });
});

afterEach(() => {
  document.documentElement.querySelectorAll('#neuralfeed-nudge-card').forEach((e) => {
    e.remove();
  });
});

describe('showNudgeCard', () => {
  it('shows one polite, labelled card in a closed shadow root', () => {
    const root = captureRoot();
    showNudgeCard('Your reminder · after 20 min scrolling', 'Still what you wanted?', '', 'n0');
    expect(
      showNudgeCard(
        'Your reminder · after 20 min scrolling',
        'Is this still it?',
        'You came to learn something.',
        'n1',
      ),
    ).toBe(true);
    expect(document.querySelectorAll('#neuralfeed-nudge-card')).toHaveLength(1);
    const card = root().querySelector('aside');
    expect(card?.getAttribute('role')).toBe('status');
    expect(card?.getAttribute('aria-live')).toBe('polite');
    expect(card?.getAttribute('aria-label')).toBe('NeuralFeed reminder');
    expect(card?.textContent).toContain('Is this still it?');
    expect(card?.textContent).toContain('You came to learn something.');
    expect(document.activeElement).toBe(document.body);
  });

  it.each([
    ['Done', 'done'],
    ['Snooze 30 min', 'snooze'],
    ['Dismiss', 'dismiss'],
  ] as const)('%s sends %s back with the nonce and removes the card', (name, answer) => {
    const root = captureRoot();
    showNudgeCard('h', 't', '', 'nonce-1');
    button(root(), name).click();
    expect(sendMessage).toHaveBeenCalledWith({ neuralfeedNudgeCard: 'nonce-1', answer });
    expect(CardAnswerMessageSchema.safeParse(sendMessage.mock.calls[0]?.[0]).success).toBe(true);
    expect(document.getElementById('neuralfeed-nudge-card')).toBeNull();
  });

  it('reports an answer the background could not receive', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    sendMessage.mockImplementation(() => Promise.reject(new Error('no receiver')));
    const root = captureRoot();
    showNudgeCard('h', 't', '', 'n');
    button(root(), 'Done').click();
    await vi.waitFor(() => {
      expect(warn).toHaveBeenCalled();
    });
  });

  it('animates only when the user allows motion', () => {
    const root = captureRoot();
    showNudgeCard('h', 't', '', 'n');
    const css = root().querySelector('style')?.textContent ?? '';
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: no-preference\)\s*\{\s*aside \{ animation/,
    );
    expect(css.split('animation').length).toBe(2);
  });
});

describe('showCardInTab', () => {
  it('resolves once the card is injected, without waiting for an answer', async () => {
    const executeScript = vi.fn(() => Promise.resolve([{ frameId: 0, result: true }]));
    Object.assign(fakeBrowser.scripting, { executeScript });
    await showCardInTab(7, { header: 'h', title: 't', body: '' }, 'n1');
    expect(executeScript).toHaveBeenCalledWith({
      target: { tabId: 7 },
      func: showNudgeCard,
      args: ['h', 't', '', 'n1'],
    });
  });

  it('rejects when the card was not shown', async () => {
    Object.assign(fakeBrowser.scripting, {
      executeScript: vi.fn(() => Promise.resolve([{ frameId: 0, result: null }])),
    });
    await expect(showCardInTab(7, { header: 'h', title: 't', body: '' }, 'n1')).rejects.toThrow();
  });
});
