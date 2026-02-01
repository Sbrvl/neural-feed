import type { Category } from '@neuralfeed/core/domain';
import { APP_MARKS } from './app-paths';
import { CategoryGlyph, GLYPH_FOR } from './glyphs';

// Its own module, so the app marks (Mac only) stay out of the extension's routes.
/** A desktop app's icon: its mark on a squircle in its brand colour, or a neutral glyph tile. */
export function AppTile({
  id,
  category,
  size = 32,
}: {
  /** The Simple Icons slug, such as "figma". */
  id: string;
  category?: Category;
  size?: 20 | 24 | 32 | 40;
}) {
  const m = APP_MARKS[id];
  if (!m) {
    return (
      <span className={`apptile apptile-${size} apptile-neutral`} aria-hidden="true">
        <CategoryGlyph
          glyph={category ? GLYPH_FOR[category] : 'apps'}
          size={Math.round(size * 0.56)}
        />
      </span>
    );
  }
  const dark = m.hex === '#000000';
  return (
    <span
      className={`apptile apptile-${size}${dark ? ' apptile-ink' : ''}`}
      style={dark ? undefined : { background: m.hex }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" width={size * 0.56} height={size * 0.56}>
        <path d={m.path} fill="#fff" />
      </svg>
    </span>
  );
}
