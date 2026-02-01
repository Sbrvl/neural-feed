import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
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

/** True when a loaded favicon is only the host's stand-in (Chrome's grey globe), not the site's own. */
export type PlaceholderCheck = (img: HTMLImageElement) => Promise<boolean>;

interface Favicons {
  resolve: FaviconResolver;
  isPlaceholder?: PlaceholderCheck;
}

const FaviconContext = createContext<Favicons>({ resolve: () => null });

/** The host's favicon source, for every SiteMark below it. */
export function FaviconProvider({
  resolve,
  isPlaceholder,
  children,
}: Favicons & { children: ReactNode }) {
  const value = useMemo(() => ({ resolve, isPlaceholder }), [resolve, isPlaceholder]);
  return <FaviconContext.Provider value={value}>{children}</FaviconContext.Provider>;
}

/**
 * Chrome's local favicon cache (needs the "favicon" permission; reads the cache, never the
 * network). `extensionOrigin` is chrome.runtime.getURL('') in the extension.
 */
export const chromeFavicons =
  (extensionOrigin: string) =>
  (domain: string): string =>
    `${extensionOrigin.replace(/\/$/, '')}/_favicon/?pageUrl=${encodeURIComponent(`https://${domain}`)}&size=32`;

/** A site Chrome can never have a favicon for (.invalid never resolves), so it gets the default. */
const NO_FAVICON_DOMAIN = 'neuralfeed.invalid';

/** A fingerprint of an image's pixels, drawn at 16 px: equal for two copies of one bitmap. */
export function imageFingerprint(img: HTMLImageElement): string | null {
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 16;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, 16, 16);
  let hash = 2166136261;
  for (const byte of ctx.getImageData(0, 0, 16, 16).data) {
    hash = Math.imul(hash ^ byte, 16777619);
  }
  return `${img.naturalWidth}x${img.naturalHeight}:${(hash >>> 0).toString(16)}`;
}

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      resolve(img);
    };
    img.onerror = () => {
      reject(new Error(`Could not load ${src}`));
    };
    img.src = src;
  });

/**
 * Chrome's _favicon answers every site, with a grey globe when it has nothing cached. This
 * fetches that globe once and treats any favicon with the same pixels as missing.
 */
export function chromePlaceholder(
  extensionOrigin: string,
  load: (src: string) => Promise<HTMLImageElement> = loadImage,
): PlaceholderCheck {
  let known: Promise<string | null> | undefined;
  return async (img) => {
    known ??= load(chromeFavicons(extensionOrigin)(NO_FAVICON_DOMAIN)).then(imageFingerprint);
    const placeholder = await known;
    return placeholder !== null && imageFingerprint(img) === placeholder;
  };
}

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
  const { resolve, isPlaceholder } = useContext(FaviconContext);
  const [failed, setFailed] = useState<string | null>(null);
  /** The favicon that passed the placeholder check; until then it stays hidden. */
  const [verified, setVerified] = useState<string | null>(null);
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
    const src = favicon;
    inner = (
      <img
        src={src}
        alt=""
        width={glyph}
        height={glyph}
        className="logo-glyph"
        style={isPlaceholder && verified !== src ? { visibility: 'hidden' } : undefined}
        onLoad={(e) => {
          if (!isPlaceholder) return;
          isPlaceholder(e.currentTarget).then(
            (placeholder) => {
              if (placeholder) setFailed(src);
              else setVerified(src);
            },
            (error: unknown) => {
              // Unknown is better shown than hidden: keep the favicon.
              console.warn('NeuralFeed could not check a favicon', error);
              setVerified(src);
            },
          );
        }}
        onError={() => {
          setFailed(src);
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
