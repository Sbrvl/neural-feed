import { createContext, useContext, useState, type ReactNode } from 'react';
import type { Category, Platform } from '@neuralfeed/core/domain';
import { PLATFORM_LABELS } from '@neuralfeed/core/labels';
import { BRANDS } from './brand-paths';
import { CategoryGlyph, GLYPH_FOR } from './glyphs';

/*
 * Logos (docs/design/system.md, "Logos"). Platforms and well-known sites use their Simple Icons
 * mark, bundled; other sites use a favicon from the host's resolver (Chrome's local _favicon
 * cache in the extension, no network request); anything else gets a neutral tile with its
 * category's line glyph, never a letter, which reads as a broken image.
 */

function Mark({ path, size, fill }: { path: string; size: number; fill: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="logo-glyph">
      <path d={path} fill={fill} />
    </svg>
  );
}

/** Near-black marks (TikTok, X, GitHub) vanish on a dark surface, so they take the text colour. */
export function inkFor(hex: string): string {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.12 ? 'var(--text)' : hex;
}

const PLATFORM_DOMAINS: Readonly<Record<string, Platform>> = {
  'youtube.com': 'youtube',
  'tiktok.com': 'tiktok',
  'instagram.com': 'instagram',
  'linkedin.com': 'linkedin',
  'x.com': 'x',
  'twitter.com': 'x',
  'reddit.com': 'reddit',
};

const brandFor = (domain: string) => BRANDS[PLATFORM_DOMAINS[domain] ?? domain];

/** A favicon URL for a registrable domain, or null when the host has none. */
export type FaviconResolver = (domain: string) => string | null;

const FaviconContext = createContext<FaviconResolver>(() => null);

/** The host's favicon source, for every SiteMark below it. */
export function FaviconProvider({
  resolve,
  children,
}: {
  resolve: FaviconResolver;
  children: ReactNode;
}) {
  return <FaviconContext.Provider value={resolve}>{children}</FaviconContext.Provider>;
}

/**
 * Chrome's local favicon cache (needs the "favicon" permission; reads the cache, never the
 * network). `extensionOrigin` is chrome.runtime.getURL('') in the extension.
 */
export const chromeFavicons =
  (extensionOrigin: string): FaviconResolver =>
  (domain) =>
    `${extensionOrigin.replace(/\/$/, '')}/_favicon/?pageUrl=${encodeURIComponent(`https://${domain}`)}&size=32`;

export type MarkSize = 20 | 24 | 32;
/** Glyph size inside each tile, about 60% of the tile, on the pixel grid. */
const GLYPH_SIZE: Readonly<Record<MarkSize, number>> = { 20: 12, 24: 14, 32: 20 };

/**
 * A site or platform in a tile. Monochrome by default; brand colour only where the row identifies
 * the platform itself (platform rows, feed cards, onboarding toggles).
 */
export function SiteMark({
  domain,
  category = 'other',
  size = 24,
  tone = 'mono',
}: {
  domain: string;
  category?: Category;
  size?: MarkSize;
  tone?: 'mono' | 'brand';
}) {
  const resolve = useContext(FaviconContext);
  const [failed, setFailed] = useState<string | null>(null);
  const brand = brandFor(domain);
  const favicon = brand ? null : resolve(domain);
  const glyph = GLYPH_SIZE[size];
  let inner: ReactNode;
  if (brand) {
    inner = (
      <Mark
        path={brand.path}
        size={glyph}
        fill={tone === 'brand' ? inkFor(brand.hex) : 'currentColor'}
      />
    );
  } else if (favicon && failed !== favicon) {
    inner = (
      <img
        src={favicon}
        alt=""
        width={glyph}
        height={glyph}
        className="logo-glyph"
        onError={() => {
          setFailed(favicon);
        }}
      />
    );
  } else {
    inner = <CategoryGlyph glyph={GLYPH_FOR[category]} size={glyph} />;
  }
  return (
    <span className={`logo logo-${size}${brand ? '' : ' logo-neutral'}`} aria-hidden="true">
      {inner}
    </span>
  );
}

/** The bare platform mark set in a line of text, at 14px. */
export function PlatformMark({ id, tone = 'brand' }: { id: Platform; tone?: 'mono' | 'brand' }) {
  const brand = BRANDS[id];
  return (
    <span className="logo-inline" aria-hidden="true">
      {brand ? (
        <Mark
          path={brand.path}
          size={14}
          fill={tone === 'brand' ? inkFor(brand.hex) : 'currentColor'}
        />
      ) : (
        <CategoryGlyph glyph="social" size={14} />
      )}
    </span>
  );
}

/** A platform's mark and name: never colour or a logo alone. */
export function PlatformName({ id, tone = 'brand' }: { id: Platform; tone?: 'mono' | 'brand' }) {
  return (
    <span className="platform-name">
      <PlatformMark id={id} tone={tone} />
      {PLATFORM_LABELS[id]}
    </span>
  );
}

/** A platform's colour as a dot, beside its name. */
export function PlatformDot({ id, size = 8 }: { id: Platform; size?: number }) {
  return (
    <span
      className="platform-dot"
      style={{ background: `var(--platform-${id})`, width: size, height: size }}
      aria-hidden="true"
    />
  );
}
