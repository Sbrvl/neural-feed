// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { adapterFor, adapterForHost } from '.';
import { at } from './test-dom';
import { youtube } from './youtube';

describe('youtube adapter', () => {
  it('matches Shorts only', () => {
    expect(youtube.matches('https://www.youtube.com/shorts/AbC_123-xyz')).toBe(true);
    expect(youtube.matches('https://www.youtube.com/watch?v=abc')).toBe(false);
    expect(youtube.matches('https://www.youtube.com/')).toBe(false);
  });

  it('reads the Short id from the URL', () => {
    expect(youtube.clipId(document, at('/shorts/AbC_123-xyz'))).toBe('AbC_123-xyz');
    expect(youtube.clipId(document, at('/watch'))).toBeNull();
  });
});

describe('adapterFor', () => {
  it('picks the adapter for each supported site and none for others', () => {
    expect(adapterFor('https://www.instagram.com/reels/x/')?.platform).toBe('instagram');
    expect(adapterFor('https://www.tiktok.com/')?.platform).toBe('tiktok');
    expect(adapterFor('https://www.youtube.com/shorts/abc')?.platform).toBe('youtube');
    expect(adapterFor('https://www.youtube.com/watch?v=abc')).toBeUndefined();
    expect(adapterFor('https://example.com/')).toBeUndefined();
  });

  it('finds the site adapter by host for the content script, on any page', () => {
    expect(adapterForHost('www.instagram.com')?.platform).toBe('instagram');
    expect(adapterForHost('example.com')).toBeUndefined();
  });
});
