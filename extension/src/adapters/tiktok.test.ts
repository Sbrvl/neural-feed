// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POLL_INTERVAL_MS } from './define-adapter';
import { tiktok } from './tiktok';
import { at, play } from './test-dom';

const FOR_YOU = `
  <div data-e2e="recommend-list-item-container">
    <div id="xgwrapper-0-7301111111111111111"><video></video></div>
  </div>
  <div data-e2e="recommend-list-item-container">
    <div id="xgwrapper-1-7302222222222222222"><video></video></div>
  </div>`;

afterEach(() => {
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('tiktok adapter', () => {
  it('matches feeds and video pages, never messages or other sites', () => {
    expect(tiktok.matches('https://www.tiktok.com/')).toBe(true);
    expect(tiktok.matches('https://www.tiktok.com/foryou')).toBe(true);
    expect(tiktok.matches('https://www.tiktok.com/@someone/video/1')).toBe(true);
    expect(tiktok.matches('https://www.tiktok.com/messages')).toBe(false);
    expect(tiktok.matches('https://www.twitter.com/')).toBe(false);
  });

  it('reads the video id from a video URL', () => {
    expect(tiktok.clipId(document, at('/@someone/video/7300000000000000001'))).toBe(
      '7300000000000000001',
    );
  });

  it('reads the playing video id from its player wrapper in the For You feed', () => {
    document.body.innerHTML = FOR_YOU;
    play(document.querySelectorAll('video')[1]);
    expect(tiktok.clipId(document, at('/foryou'))).toBe('7302222222222222222');
  });

  it('falls back to the video link inside the feed item', () => {
    document.body.innerHTML = `
      <article><a href="/@someone/video/7303333333333333333">open</a><video></video></article>`;
    play(document.querySelector('video'));
    expect(tiktok.clipId(document, at('/'))).toBe('7303333333333333333');
  });

  it('reports a change when another video starts playing on the same URL', () => {
    vi.useFakeTimers();
    document.body.innerHTML = FOR_YOU;
    const [first, second] = document.querySelectorAll('video');
    play(first);
    const seen: string[] = [];
    const dispose = tiktok.observe((id) => seen.push(id));
    play(first, false);
    vi.advanceTimersByTime(POLL_INTERVAL_MS);
    play(second);
    vi.advanceTimersByTime(POLL_INTERVAL_MS * 2);
    dispose();
    expect(seen).toEqual(['7302222222222222222']);
  });
});
