import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectAccessible } from '../test/axe';
import { AppTile } from './AppTile';
import {
  chromeFavicons,
  FaviconProvider,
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
