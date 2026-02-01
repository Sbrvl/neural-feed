// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { isWritingTarget } from './activity';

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

  it('ignores targets that are not elements', () => {
    expect(isWritingTarget(null)).toBe(false);
    expect(isWritingTarget(document)).toBe(false);
  });
});
