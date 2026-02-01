// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { showCardInTab, showNudgeCard } from './card';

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

afterEach(() => {
  document.documentElement.querySelectorAll('#neuralfeed-nudge-card').forEach((e) => {
    e.remove();
  });
});

describe('showNudgeCard', () => {
  it('shows one polite, labelled card in a closed shadow root', () => {
    const root = captureRoot();
    void showNudgeCard('Your reminder · after 20 min scrolling', 'Still what you wanted?', '');
    void showNudgeCard(
      'Your reminder · after 20 min scrolling',
      'Is this still it?',
      'You came to learn something.',
    );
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
  ] as const)('%s answers %s and removes the card', async (name, answer) => {
    const root = captureRoot();
    const shown = showNudgeCard('h', 't', '');
    button(root(), name).click();
    await expect(shown).resolves.toBe(answer);
    expect(document.getElementById('neuralfeed-nudge-card')).toBeNull();
  });

  it('is dismissed with Escape', async () => {
    const root = captureRoot();
    const shown = showNudgeCard('h', 't', '');
    button(root(), 'Done').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    await expect(shown).resolves.toBe('dismiss');
  });

  it('animates only when the user allows motion', () => {
    const root = captureRoot();
    void showNudgeCard('h', 't', '');
    const css = root().querySelector('style')?.textContent ?? '';
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: no-preference\)\s*\{\s*aside \{ animation/,
    );
    expect(css.split('animation').length).toBe(2);
  });
});

describe('showCardInTab', () => {
  it("injects the card and returns the user's answer", async () => {
    const executeScript = vi.fn(() => Promise.resolve([{ frameId: 0, result: 'snooze' }]));
    Object.assign(fakeBrowser.scripting, { executeScript });
    await expect(showCardInTab(7, { header: 'h', title: 't', body: '' })).resolves.toBe('snooze');
    expect(executeScript).toHaveBeenCalledWith({
      target: { tabId: 7 },
      func: showNudgeCard,
      args: ['h', 't', ''],
    });
  });
});
