import { BRANDS } from './brand-paths';
import { categoryOf, type PlatformId, type SiteCategory } from './data';
import { APP_MARKS } from './app-paths';

/*
 * Logos (docs/design/system.md, "Logos"). Platforms use their Simple Icons mark; other sites use the
 * favicon from Chrome's local cache (chrome-extension://<id>/_favicon/?pageUrl=https://<domain>&size=32),
 * which needs the "favicon" permission and makes no network request. The prototype has no extension id,
 * so the bundled marks stand in for that cache. A site with no mark (LinkedIn, Amazon, Slack and OpenAI
 * asked Simple Icons not to carry theirs) gets a neutral tile with its category's glyph, never a letter.
 */

/** Line glyphs on a 24 grid, one per site category, for sites and apps with no mark. */
const CATEGORY_GLYPH: Record<SiteCategory | 'Apps', string> = {
  Social: 'M4.5 5.5h15v10h-9l-4.5 3.5v-3.5h-1.5z',
  Shopping: 'M5.5 8.5h13l-1 11h-11z M9 8.5V7a3 3 0 0 1 6 0v1.5',
  'Long-form': 'M6.5 3.5h11v17h-11z M9.5 8h5 M9.5 11.5h5 M9.5 15h3',
  News: 'M4.5 5.5h12v13h-10a2 2 0 0 1-2-2z M16.5 9.5h3v7a2 2 0 0 1-2 2 M7.5 9h6 M7.5 12.5h6',
  'Reference and docs': 'M5.5 5a1.5 1.5 0 0 1 1.5-1.5h11v14H7A1.5 1.5 0 0 0 5.5 19z M5.5 19A1.5 1.5 0 0 0 7 20.5h11',
  Learning: 'M2.5 9.5l9.5-5 9.5 5-9.5 5z M6.5 11.5v4.5c3.3 2.2 7.7 2.2 11 0v-4.5',
  'AI assistants': 'M12 3.5l1.9 6.6 6.6 1.9-6.6 1.9-1.9 6.6-1.9-6.6-6.6-1.9 6.6-1.9z',
  'Work tools': 'M3.5 7.5h17v12h-17z M9 7.5v-2h6v2',
  Communication: 'M3.5 6.5h17v11h-17z M3.5 7l8.5 6 8.5-6',
  Video: 'M3.5 5.5h17v13h-17z M10 9l5 3-5 3z',
  Entertainment: 'M3.5 5.5h17v13h-17z M10 9l5 3-5 3z',
  Apps: 'M5 5h5.5v5.5H5z M13.5 5H19v5.5h-5.5z M5 13.5h5.5V19H5z M13.5 13.5H19V19h-5.5z',
};

function CategoryGlyph({ category, size }: { category: SiteCategory | 'Apps'; size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" className="logo-glyph">
      <path d={CATEGORY_GLYPH[category]} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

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
    <span className={`logo logo-${size}${brand ? '' : ' logo-neutral'}`} aria-hidden="true">
      {brand ? <Glyph path={brand.path} size={GLYPH[size]} fill={tone === 'brand' ? inkFor(brand.hex) : 'currentColor'} /> : <CategoryGlyph category={categoryOf(domain)} size={GLYPH[size]} />}
    </span>
  );
}

/** The bare mark set in a line of text, at 14px. Falls back to the category glyph when there is no mark. */
export function PlatformMark({ id, tone = 'brand' }: { id: PlatformId; tone?: 'mono' | 'brand' }) {
  const brand = BRANDS[id];
  if (!brand)
    return (
      <span className="logo-inline" aria-hidden="true">
        <CategoryGlyph category="Social" size={14} />
      </span>
    );
  return (
    <span className="logo-inline" aria-hidden="true">
      <Glyph path={brand.path} size={14} fill={tone === 'brand' ? inkFor(brand.hex) : 'currentColor'} />
    </span>
  );
}

/** A desktop app's icon, simulated: its Simple Icons mark on a squircle in its brand colour; a neutral glyph tile when absent. */
/** The Simple Icons slug for an app's display name ("Messages" → "imessage"), if it has a mark. */
export const appIdFor = (name: string) => Object.entries(APP_MARKS).find(([, m]) => m.title === name)?.[0] ?? name.toLowerCase();

/** Apps with no mark, by what they are for. */
const APP_CATEGORY: Record<string, SiteCategory> = { slack: 'Communication', imessage: 'Communication', googlechrome: 'Work tools' };

export function AppTile({ id, name, size = 32 }: { id: string; name: string; size?: 20 | 24 | 32 | 40 }) {
  const m = APP_MARKS[id];
  if (!m) {
    return (
      <span className={`apptile apptile-${size} apptile-neutral`} aria-hidden="true" data-app={name}>
        <CategoryGlyph category={APP_CATEGORY[id] ?? 'Apps'} size={Math.round(size * 0.56)} />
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
