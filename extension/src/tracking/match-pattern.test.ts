import { describe, expect, it } from 'vitest';
import { matchesPattern } from './match-pattern';

describe('matchesPattern', () => {
  it.each([
    ['https://www.youtube.com/watch?v=1', 'https://www.youtube.com/*', true],
    ['https://m.youtube.com/', 'https://www.youtube.com/*', false],
    ['https://news.example.com/a', 'https://*/*', true],
    ['http://news.example.com/a', 'https://*/*', false],
    ['not a url', 'https://*/*', false],
    ['https://x.com/', '<all_urls>', false],
  ])('%s under %s: %s', (url, pattern, expected) => {
    expect(matchesPattern(url, pattern)).toBe(expected);
  });
});
