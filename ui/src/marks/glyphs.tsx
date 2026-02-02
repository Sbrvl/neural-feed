import type { Category } from '@neuralfeed/core/domain';

/** Line glyphs on a 24 grid, one per site category, for sites and apps with no mark. */
const GLYPH_PATHS = {
  social: 'M4.5 5.5h15v10h-9l-4.5 3.5v-3.5h-1.5z',
  shopping: 'M5.5 8.5h13l-1 11h-11z M9 8.5V7a3 3 0 0 1 6 0v1.5',
  longform: 'M6.5 3.5h11v17h-11z M9.5 8h5 M9.5 11.5h5 M9.5 15h3',
  news: 'M4.5 5.5h12v13h-10a2 2 0 0 1-2-2z M16.5 9.5h3v7a2 2 0 0 1-2 2 M7.5 9h6 M7.5 12.5h6',
  reference:
    'M5.5 5a1.5 1.5 0 0 1 1.5-1.5h11v14H7A1.5 1.5 0 0 0 5.5 19z M5.5 19A1.5 1.5 0 0 0 7 20.5h11',
  learning: 'M2.5 9.5l9.5-5 9.5 5-9.5 5z M6.5 11.5v4.5c3.3 2.2 7.7 2.2 11 0v-4.5',
  ai: 'M12 3.5l1.9 6.6 6.6 1.9-6.6 1.9-1.9 6.6-1.9-6.6-6.6-1.9 6.6-1.9z',
  work: 'M3.5 7.5h17v12h-17z M9 7.5v-2h6v2',
  communication: 'M3.5 6.5h17v11h-17z M3.5 7l8.5 6 8.5-6',
  video: 'M3.5 5.5h17v13h-17z M10 9l5 3-5 3z',
  web: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z M3.5 12h17 M12 3.5c2.5 2.6 2.5 14.4 0 17 M12 3.5c-2.5 2.6-2.5 14.4 0 17',
  apps: 'M5 5h5.5v5.5H5z M13.5 5H19v5.5h-5.5z M5 13.5h5.5V19H5z M13.5 13.5H19V19h-5.5z',
} as const;
export type GlyphName = keyof typeof GLYPH_PATHS;

export const GLYPH_FOR: Readonly<Record<Category, GlyphName>> = {
  social: 'social',
  news: 'news',
  longform: 'longform',
  reference: 'reference',
  learning: 'learning',
  video: 'video',
  work: 'work',
  communication: 'communication',
  ai: 'ai',
  shopping: 'shopping',
  entertainment: 'video',
  banking: 'web',
  health: 'web',
  adult: 'web',
  other: 'web',
};

export function CategoryGlyph({ glyph, size }: { glyph: GlyphName; size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="logo-glyph">
      <path
        d={GLYPH_PATHS[glyph]}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}
