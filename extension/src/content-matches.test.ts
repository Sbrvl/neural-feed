import { describe, expect, it } from 'vitest';
import content from './entrypoints/content';

describe('content script', () => {
  it('runs on every YouTube page, so Shorts reached without a page load are followed', () => {
    expect(content.matches).toContain('https://www.youtube.com/*');
  });
});
