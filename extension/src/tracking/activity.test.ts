// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { createActivityMonitor, isWritingTarget } from './activity';

const el = (html: string) => {
  document.body.innerHTML = html;
  const target = document.querySelector('[data-target]');
  if (target === null) throw new Error('No target');
  return target;
};

describe('isWritingTarget', () => {
  it.each([
    ['<input data-target>', true],
    ['<input type="search" data-target>', true],
    ['<textarea data-target></textarea>', true],
    ['<div contenteditable><p data-target>x</p></div>', true],
    ['<input type="password" data-target>', false],
    ['<input type="checkbox" data-target>', false],
    ['<input autocomplete="current-password" data-target>', false],
    ['<textarea autocomplete="one-time-code" data-target></textarea>', false],
    ['<div contenteditable="false"><p data-target>x</p></div>', false],
    ['<com-1password-menu><div contenteditable data-target>x</div></com-1password-menu>', false],
    ['<div data-lastpass-root><input data-target></div>', false],
    ['<p data-target>text</p>', false],
  ])('%s counts: %s', (html, writing) => {
    expect(isWritingTarget(el(html))).toBe(writing);
  });

  it('counts an IME composition once, not each candidate key', () => {
    document.body.innerHTML = '<textarea></textarea>';
    const monitor = createActivityMonitor(document, () => 0);
    const field = document.querySelector('textarea');
    for (let i = 0; i < 5; i++)
      field?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, isComposing: true }));
    field?.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
    field?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, repeat: true }));
    expect(monitor.takeKeystrokes()).toBe(1);
    monitor.dispose();
  });

  it('ignores fields inside a password manager shadow root', () => {
    document.body.innerHTML = '<com-1password-menu></com-1password-menu>';
    const host = document.querySelector('com-1password-menu');
    const field = document.createElement('input');
    host?.attachShadow({ mode: 'open' }).append(field);
    const monitor = createActivityMonitor(document, () => 0);
    for (let i = 0; i < 3; i++)
      field.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, composed: true }));
    expect(monitor.takeKeystrokes()).toBe(0);
    monitor.dispose();
  });

  it('ignores targets that are not elements', () => {
    expect(isWritingTarget(null)).toBe(false);
    expect(isWritingTarget(document)).toBe(false);
  });
});
