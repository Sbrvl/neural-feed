// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { instagram } from './instagram';
import { POLL_INTERVAL_MS } from './define-adapter';
import { at, play } from './test-dom';

const FEED = `
  <main>
    <article><a href="/p/FIRSTpost1/">post</a><video></video></article>
    <article><a href="/reel/SecondReel_2/">reel</a><video></video></article>
  </main>`;

afterEach(() => {
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('instagram adapter', () => {
  it('matches the feed, reels, posts and explore, never messages or other sites', () => {
    expect(instagram.matches('https://www.instagram.com/')).toBe(true);
    expect(instagram.matches('https://www.instagram.com/reels/ABC/')).toBe(true);
    expect(instagram.matches('https://www.instagram.com/explore/')).toBe(true);
    expect(instagram.matches('https://www.instagram.com/direct/inbox/')).toBe(false);
    expect(instagram.matches('https://www.instagram.com/accounts/edit/')).toBe(false);
    expect(instagram.matches('https://www.tiktok.com/')).toBe(false);
    expect(instagram.matches('not a url')).toBe(false);
  });

  it('reads the reel code from /reels/ and /reel/ URLs', () => {
    expect(instagram.clipId(document, at('/reels/C1a2B3c4D5e/'))).toBe('C1a2B3c4D5e');
    expect(instagram.clipId(document, at('/reel/C1a2B3c4D5e/'))).toBe('C1a2B3c4D5e');
  });

  it('reads the permalink of the playing post in the home feed', () => {
    document.body.innerHTML = FEED;
    play(document.querySelectorAll('video')[1]);
    expect(instagram.clipId(document, at('/'))).toBe('SecondReel_2');
  });

  it('returns null when nothing is playing', () => {
    document.body.innerHTML = FEED;
    expect(instagram.clipId(document, at('/'))).toBeNull();
  });

  it('reports each new reel once when the URL changes', () => {
    vi.useFakeTimers();
    history.pushState({}, '', '/reels/first/');
    const seen: string[] = [];
    const dispose = instagram.observe((id) => seen.push(id));
    vi.advanceTimersByTime(POLL_INTERVAL_MS * 2);
    history.pushState({}, '', '/reels/second/');
    vi.advanceTimersByTime(POLL_INTERVAL_MS * 3);
    dispose();
    history.pushState({}, '', '/reels/third/');
    vi.advanceTimersByTime(POLL_INTERVAL_MS * 2);
    expect(seen).toEqual(['second']);
  });
});
