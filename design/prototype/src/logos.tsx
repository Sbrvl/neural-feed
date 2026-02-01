import { BRANDS } from './brand-paths';
import type { PlatformId } from './data';
import { APP_MARKS } from './app-paths';

/*
 * Logos (docs/design/system.md, "Logos"). Platforms use their Simple Icons mark; other sites use the
 * favicon from Chrome's local cache (chrome-extension://<id>/_favicon/?pageUrl=https://<domain>&size=32),
 * which needs the "favicon" permission and makes no network request. The prototype has no extension id,
 * so the bundled marks stand in for that cache, and every other site gets a letter tile, as a missing
 * favicon would.
 */

export type LogoSize = 20 | 24 | 32;
/** Glyph size inside each tile, about 60% of the tile, on the pixel grid. */
const GLYPH: Record<LogoSize, number> = { 20: 12, 24: 14, 32: 20 };

const PLATFORM_DOMAIN: Record<string, PlatformId> = {
  'youtube.com': 'youtube', 'tiktok.com': 'tiktok', 'instagram.com': 'instagram', 'linkedin.com': 'linkedin', 'x.com': 'x', 'reddit.com': 'reddit',
};

const brandFor = (key: string) => BRANDS[PLATFORM_DOMAIN[key] ?? key];

/** Near-black marks (TikTok, X, GitHub) vanish on a dark surface, so they take the text colour instead. */
function inkFor(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! < 0.12 ? 'var(--text)' : hex;
}

const PREFIXES = /^(www|app|mail|docs|meet|web|developer|chat|m)\./;
export const letterFor = (domain: string): string => (domain.replace(PREFIXES, '')[0] ?? '?').toUpperCase();

function Glyph({ path, size, fill }: { path: string; size: number; fill: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" className="logo-glyph">
      <path d={path} fill={fill} />
    </svg>
  );
}

/**
 * A site or platform in a tile. Monochrome by default; brand colour only where the row identifies
 * the platform itself (platform rows, feed cards, the onboarding toggles).
 */
export function SiteIcon({ domain, size = 24, tone = 'mono' }: { domain: string; size?: LogoSize; tone?: 'mono' | 'brand' }) {
  const brand = brandFor(domain);
  return (
    <span className={`logo logo-${size}${brand ? '' : ' logo-letter'}`} aria-hidden="true">
      {brand ? <Glyph path={brand.path} size={GLYPH[size]} fill={tone === 'brand' ? inkFor(brand.hex) : 'currentColor'} /> : letterFor(domain)}
    </span>
  );
}

/** The bare mark set in a line of text, at 14px. Falls back to a letter when there is no mark. */
export function PlatformMark({ id, tone = 'brand' }: { id: PlatformId; tone?: 'mono' | 'brand' }) {
  const brand = BRANDS[id];
  if (!brand) return <span className="logo-inline logo-inline-letter" aria-hidden="true">{id[0]!.toUpperCase()}</span>;
  return (
    <span className="logo-inline" aria-hidden="true">
      <Glyph path={brand.path} size={14} fill={tone === 'brand' ? inkFor(brand.hex) : 'currentColor'} />
    </span>
  );
}

/** A desktop app's icon, simulated: its Simple Icons mark on a squircle in its brand colour. Letter tile when absent. */
/** The Simple Icons slug for an app's display name ("Messages" → "imessage"), if it has a mark. */
export const appIdFor = (name: string) => Object.entries(APP_MARKS).find(([, m]) => m.title === name)?.[0] ?? name.toLowerCase();

export function AppTile({ id, name, size = 32 }: { id: string; name: string; size?: 20 | 24 | 32 | 40 }) {
  const m = APP_MARKS[id];
  if (!m) {
    return (
      <span className={`apptile apptile-${size} apptile-letter`} aria-hidden="true">
        {name[0]}
      </span>
    );
  }
  const dark = m.hex === '#000000';
  return (
    <span className={`apptile apptile-${size}${dark ? ' apptile-ink' : ''}`} style={dark ? undefined : { background: m.hex }} aria-hidden="true">
      <svg viewBox="0 0 24 24" width={size * 0.56} height={size * 0.56}>
        <path d={m.path} fill="#fff" />
      </svg>
    </span>
  );
}
