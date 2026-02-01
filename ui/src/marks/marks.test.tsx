import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectAccessible } from '../test/axe';
import { AppTile } from './AppTile';
import {
  chromeFavicons,
  chromePlaceholder,
  FaviconProvider,
  imageFingerprint,
  inkFor,
  PlatformDot,
  PlatformMark,
  PlatformName,
  SiteMark,
} from './SiteMark';

describe('SiteMark', () => {
  it('uses the bundled mark for platforms, by id or domain', () => {
    const { container } = render(
      <>
        <SiteMark domain="youtube.com" tone="brand" />
        <SiteMark domain="github.com" size={32} />
      </>,
    );
    const tiles = container.querySelectorAll('.logo');
    expect(tiles[0]?.className).toBe('logo logo-24');
    expect(tiles[0]?.querySelector('path')?.getAttribute('fill')).toBe('#FF0000');
    expect(tiles[1]?.querySelector('path')?.getAttribute('fill')).toBe('currentColor');
  });

  it('falls back to the favicon, then to the category glyph, never a letter', () => {
    const { container } = render(
      <FaviconProvider resolve={chromeFavicons('chrome-extension://abc/')}>
        <SiteMark domain="theatlantic.com" category="longform" />
      </FaviconProvider>,
    );
    const img = container.querySelector('img');
    expect(img?.getAttribute('src')).toBe(
      'chrome-extension://abc/_favicon/?pageUrl=https%3A%2F%2Ftheatlantic.com&size=32',
    );
    if (img) fireEvent.error(img);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('.logo-neutral path')?.getAttribute('stroke')).toBe(
      'currentColor',
    );
    expect(container.textContent).toBe('');
  });

  it.each([
    [true, 'falls back to the glyph when the favicon is only the default globe'],
    [false, 'shows a real favicon once it passes the placeholder check'],
  ])('%s: %s', async (placeholder) => {
    const isPlaceholder = vi.fn(() => Promise.resolve(placeholder));
    const { container } = render(
      <FaviconProvider
        resolve={chromeFavicons('chrome-extension://abc/')}
        isPlaceholder={isPlaceholder}
      >
        <SiteMark domain="example.org" category="news" />
      </FaviconProvider>,
    );
    const img = container.querySelector('img');
    if (!img) throw new Error('no favicon');
    expect(img.style.visibility).toBe('hidden');
    await act(async () => {
      fireEvent.load(img);
      await Promise.resolve();
    });
    expect(isPlaceholder).toHaveBeenCalledWith(img);
    if (placeholder) expect(container.querySelector('img')).toBeNull();
    else expect(container.querySelector('img')?.style.visibility).toBe('');
  });

  it('keeps the favicon when the check fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { container } = render(
      <FaviconProvider
        resolve={chromeFavicons('chrome-extension://abc/')}
        isPlaceholder={() => Promise.reject(new Error('tainted'))}
      >
        <SiteMark domain="example.org" />
      </FaviconProvider>,
    );
    const img = container.querySelector('img');
    if (!img) throw new Error('no favicon');
    await act(async () => {
      fireEvent.load(img);
      await Promise.resolve();
    });
    expect(container.querySelector('img')?.style.visibility).toBe('');
    expect(warn).toHaveBeenCalledOnce();
  });

  it('shows the glyph when the host has no favicons', () => {
    const { container } = render(<SiteMark domain="linkedin.com" category="social" size={20} />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('.logo-neutral')).not.toBeNull();
  });

  it('keeps near-black marks visible in dark mode', () => {
    expect(inkFor('#000000')).toBe('var(--text)');
    expect(inkFor('#181717')).toBe('var(--text)');
    expect(inkFor('#FF4500')).toBe('#FF4500');
  });

  it('names platforms in words beside their marks', async () => {
    const { container } = render(
      <p>
        <PlatformName id="reddit" />
        <PlatformName id="linkedin" tone="mono" />
        <PlatformMark id="tiktok" tone="mono" />
        <PlatformDot id="x" />
      </p>,
    );
    expect(screen.getByText('Reddit')).toBeDefined();
    expect(container.querySelector('.platform-dot')?.getAttribute('style')).toContain(
      'var(--platform-x)',
    );
    await expectAccessible(container);
  });

  it('draws app tiles with or without a mark', () => {
    const { container } = render(
      <>
        <AppTile id="figma" />
        <AppTile id="appletv" size={20} />
        <AppTile id="slack" category="communication" size={40} />
        <AppTile id="unknown" />
      </>,
    );
    const tiles = [...container.querySelectorAll('.apptile')].map((t) => t.className);
    expect(tiles).toEqual([
      'apptile apptile-32',
      'apptile apptile-20 apptile-ink',
      'apptile apptile-40 apptile-neutral',
      'apptile apptile-32 apptile-neutral',
    ]);
  });
});

describe('chromePlaceholder', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** A fake 2D canvas whose pixels are the image's alt text, so equal alts hash equal. */
  const fakeCanvas = () => {
    let drawn = '';
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      () =>
        ({
          drawImage: (img: HTMLImageElement) => {
            drawn = img.alt;
          },
          getImageData: () => ({ data: Uint8ClampedArray.from(drawn, (c) => c.charCodeAt(0)) }),
        }) as unknown as CanvasRenderingContext2D,
    );
  };
  const image = (pixels: string) => {
    const img = new Image();
    img.alt = pixels;
    return img;
  };

  it('fingerprints equal pixels equally', () => {
    fakeCanvas();
    expect(imageFingerprint(image('globe'))).toBe(imageFingerprint(image('globe')));
    expect(imageFingerprint(image('globe'))).not.toBe(imageFingerprint(image('site')));
  });

  it('matches favicons against the default fetched once for a site with none', async () => {
    fakeCanvas();
    const load = vi.fn(() => Promise.resolve(image('globe')));
    const check = chromePlaceholder('chrome-extension://abc/', load);
    expect(await check(image('globe'))).toBe(true);
    expect(await check(image('site'))).toBe(false);
    expect(load).toHaveBeenCalledOnce();
    expect(load).toHaveBeenCalledWith(
      'chrome-extension://abc/_favicon/?pageUrl=https%3A%2F%2Fneuralfeed.invalid&size=32',
    );
  });

  it('treats nothing as a placeholder without a canvas', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const check = chromePlaceholder('chrome-extension://abc/', () =>
      Promise.resolve(image('globe')),
    );
    expect(await check(image('globe'))).toBe(false);
  });
});
