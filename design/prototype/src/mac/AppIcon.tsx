import { useId } from 'react';
import { arc } from 'd3-shape';

/**
 * App icon concept (D44): a paper squircle on the macOS grid (824 px body in a 1024 canvas, a
 * superellipse with n = 5) holding today's ring. Three active-mode arcs fill most of the ring and
 * the rest is track, so the icon reads as "a day, mostly yours". The feed mark sits in the centre.
 * Colours are fixed per appearance because an icon is an asset, not a themed surface.
 */
const SQUIRCLE = 'M924.0 512.0L923.6 650.4L922.6 694.5L920.8 726.3L918.3 751.9L915.1 773.7L911.2 792.6L906.4 809.3L901.0 824.2L894.7 837.7L887.6 849.8L879.6 860.8L870.7 870.7L860.8 879.6L849.8 887.6L837.7 894.7L824.2 901.0L809.3 906.4L792.6 911.2L773.7 915.1L751.9 918.3L726.3 920.8L694.5 922.6L650.4 923.6L512.0 924.0L373.6 923.6L329.5 922.6L297.7 920.8L272.1 918.3L250.3 915.1L231.4 911.2L214.7 906.4L199.8 901.0L186.3 894.7L174.2 887.6L163.2 879.6L153.3 870.7L144.4 860.8L136.4 849.8L129.3 837.7L123.0 824.2L117.6 809.3L112.8 792.6L108.9 773.7L105.7 751.9L103.2 726.3L101.4 694.5L100.4 650.4L100.0 512.0L100.4 373.6L101.4 329.5L103.2 297.7L105.7 272.1L108.9 250.3L112.8 231.4L117.6 214.7L123.0 199.8L129.3 186.3L136.4 174.2L144.4 163.2L153.3 153.3L163.2 144.4L174.2 136.4L186.3 129.3L199.8 123.0L214.7 117.6L231.4 112.8L250.3 108.9L272.1 105.7L297.7 103.2L329.5 101.4L373.6 100.4L512.0 100.0L650.4 100.4L694.5 101.4L726.3 103.2L751.9 105.7L773.7 108.9L792.6 112.8L809.3 117.6L824.2 123.0L837.7 129.3L849.8 136.4L860.8 144.4L870.7 153.3L879.6 163.2L887.6 174.2L894.7 186.3L901.0 199.8L906.4 214.7L911.2 231.4L915.1 250.3L918.3 272.1L920.8 297.7L922.6 329.5L923.6 373.6Z';

const LOOKS = {
  light: { top: '#fdfcf9', bottom: '#e8e4db', track: '#dcd7cc', ink: '#1d1d1b', arcs: ['#496fbd', '#657c61', '#947100'], edge: 'rgba(255,255,255,0.9)' },
  dark: { top: '#34332f', bottom: '#151513', track: '#3d3c38', ink: '#f3f1ea', arcs: ['#6c90e6', '#a5c39d', '#dfb446'], edge: 'rgba(255,255,255,0.16)' },
} as const;

// Shares of the ring, clockwise from 12 o'clock: Create, Deep read, Learn, then track.
const SHARES = [0.4, 0.16, 0.14];
const GAP = 0.05; // radians between segments
const ring = arc<{ a0: number; a1: number }>()
  .innerRadius(196)
  .outerRadius(296)
  .cornerRadius(18)
  .startAngle((d) => d.a0)
  .endAngle((d) => d.a1);

const smallRing = arc<{ a0: number; a1: number }>()
  .innerRadius(170)
  .outerRadius(350)
  .cornerRadius(30)
  .startAngle((d) => d.a0)
  .endAngle((d) => d.a1);

function segments() {
  const out: { a0: number; a1: number }[] = [];
  let a = 0;
  for (const s of SHARES) {
    out.push({ a0: a + GAP / 2, a1: a + s * 2 * Math.PI - GAP / 2 });
    a += s * 2 * Math.PI;
  }
  return { arcs: out, track: { a0: a + GAP / 2, a1: 2 * Math.PI - GAP / 2 } };
}

export function AppIcon({ size = 64, look, grid = false, title }: { size?: number; look?: 'light' | 'dark'; grid?: boolean; title?: string }) {
  if (!look) {
    // Follows the appearance: both drawn, CSS shows one.
    return (
      <span className="appicon-auto" style={{ width: size, height: size }} role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
        <AppIcon size={size} look="light" grid={grid} />
        <AppIcon size={size} look="dark" grid={grid} />
      </span>
    );
  }
  return <IconSvg size={size} look={look} grid={grid} title={title} />;
}

function IconSvg({ size, look, grid, title }: { size: number; look: 'light' | 'dark'; grid: boolean; title?: string }) {
  const id = useId().replace(/:/g, '');
  const c = LOOKS[look];
  const { arcs, track } = segments();
  // At 32 px the full ring and mark turn to mush, so it draws a thicker ring (one arc for the active
  // share in the Create colour, one for the rest) around a dot in the Learn colour. At 16 px even that
  // is a blob, so the tile carries the feed mark alone, its bars sized to whole pixels (2 px bars, 1 px gaps).
  const small = size <= 32;
  const tiny = size <= 16;
  const active = SHARES.reduce((a, s) => a + s, 0) * 2 * Math.PI;
  return (
    <svg
      className={`appicon appicon-${look}`}
      width={size}
      height={size}
      viewBox="0 0 1024 1024"
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <defs>
        <linearGradient id={`b${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={c.top} />
          <stop offset="1" stopColor={c.bottom} />
        </linearGradient>
        <filter id={`s${id}`} x="-10%" y="-10%" width="120%" height="130%">
          <feDropShadow dx="0" dy="12" stdDeviation="14" floodColor="#000" floodOpacity="0.28" />
        </filter>
      </defs>
      {small ? (
        // Small sizes: no shadow (it blurs into a smudge), a body that fills more of the canvas, and a
        // one-pixel hairline so the tile holds its edge on any background.
        <g transform="translate(512 512) scale(1.1) translate(-512 -512)">
          <path d={SQUIRCLE} fill={c.top} stroke={look === 'light' ? 'rgba(0,0,0,0.18)' : 'rgba(255,255,255,0.22)'} strokeWidth={1024 / size} />
        </g>
      ) : (
        <>
          <path d={SQUIRCLE} fill={`url(#b${id})`} filter={`url(#s${id})`} />
          <path d={SQUIRCLE} fill="none" stroke={c.edge} strokeWidth="3" />
        </>
      )}
      {tiny ? (
        <g fill={c.ink}>
          <rect x="256" y="256" width="512" height="128" rx="64" />
          <rect x="256" y="448" width="384" height="128" rx="64" />
          <rect x="256" y="640" width="256" height="128" rx="64" />
        </g>
      ) : small ? (
        <g transform="translate(512 512)">
          <path d={smallRing({ a0: active + 0.12, a1: 2 * Math.PI - 0.12 }) ?? ''} fill={c.track} />
          <path d={smallRing({ a0: 0.12, a1: active - 0.12 }) ?? ''} fill={c.arcs[0]} />
          <circle r="96" fill={c.arcs[2]} />
        </g>
      ) : (
        <g transform="translate(512 512)">
          <path d={ring(track) ?? ''} fill={c.track} />
          {arcs.map((a, i) => (
            <path key={i} d={ring(a) ?? ''} fill={c.arcs[i]} />
          ))}
          {/* The feed mark: three lines of decreasing length. */}
          <g fill={c.ink}>
            <rect x="-84" y="-74" width="168" height="36" rx="18" />
            <rect x="-84" y="-18" width="128" height="36" rx="18" />
            <rect x="-84" y="38" width="84" height="36" rx="18" />
          </g>
        </g>
      )}
      {grid && <IconGrid />}
    </svg>
  );
}

/** The macOS icon grid, drawn over the concept to show the body and keylines. */
function IconGrid() {
  return (
    <g fill="none" stroke="#e5484d" strokeWidth="2" opacity="0.7">
      <rect x="0.5" y="0.5" width="1023" height="1023" />
      <rect x="100" y="100" width="824" height="824" />
      <circle cx="512" cy="512" r="412" />
      <circle cx="512" cy="512" r="296" />
      <circle cx="512" cy="512" r="196" />
      <line x1="512" y1="0" x2="512" y2="1024" />
      <line x1="0" y1="512" x2="1024" y2="512" />
      <line x1="0" y1="0" x2="1024" y2="1024" />
      <line x1="1024" y1="0" x2="0" y2="1024" />
    </g>
  );
}
