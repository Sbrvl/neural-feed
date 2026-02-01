import type { SVGProps } from 'react';

/* 16px icons on a 16px grid, 1.5px stroke, round caps. Drawn for this product; no icon font. */
const paths = {
  week: 'M2.75 4.75h10.5v8.5H2.75zM2.75 7.25h10.5M5.5 2.75v3M10.5 2.75v3',
  platforms: 'M2.75 2.75h4v4h-4zM9.25 2.75h4v4h-4zM2.75 9.25h4v4h-4zM9.25 9.25h4v4h-4z',
  feeds: 'M2.75 3.75h10.5M2.75 8h10.5M2.75 12.25h6.5',
  settings: 'M2.75 4.5h6.5M12.25 4.5h1M2.75 11.5h1M6.75 11.5h6.5M9.25 3v3M3.75 10v3',
  info: 'M8 7.25v4M8 4.75v.01M8 14.25A6.25 6.25 0 1 0 8 1.75a6.25 6.25 0 0 0 0 12.5Z',
  chevronLeft: 'M9.75 3.75 5.5 8l4.25 4.25',
  chevronRight: 'M6.25 3.75 10.5 8l-4.25 4.25',
  chevronDown: 'M3.75 6.25 8 10.5l4.25-4.25',
  arrowRight: 'M3 8h9.5M8.75 4.25 12.5 8l-3.75 3.75',
  arrowUpRight: 'M5 11 11 5M5.75 5H11v5.25',
  pause: 'M5.75 3.25v9.5M10.25 3.25v9.5',
  play: 'M5 3.5v9l7.5-4.5z',
  download: 'M8 2.75v7.5M4.75 7.25 8 10.5l3.25-3.25M2.75 13.25h10.5',
  trash: 'M2.75 4.25h10.5M6.25 4.25V2.75h3.5v1.5M4.25 4.25l.6 9h6.3l.6-9',
  lock: 'M4.25 7.25h7.5v6h-7.5zM5.75 7.25V5.5a2.25 2.25 0 0 1 4.5 0v1.75',
  check: 'M3.25 8.5 6.5 11.75l6.25-7.5',
  close: 'M4 4l8 8M12 4l-8 8',
  more: 'M3.5 8h.01M8 8h.01M12.5 8h.01',
  sun: 'M8 10.75a2.75 2.75 0 1 0 0-5.5 2.75 2.75 0 0 0 0 5.5ZM8 1.5v1.25M8 13.25v1.25M1.5 8h1.25M13.25 8h1.25M3.4 3.4l.9.9M11.7 11.7l.9.9M3.4 12.6l.9-.9M11.7 4.3l.9-.9',
  moon: 'M13.25 9.6A5.5 5.5 0 0 1 6.4 2.75a5.5 5.5 0 1 0 6.85 6.85Z',
  share: 'M8 2.5v8M5 5.25 8 2.25l3 3M3.25 8.75v4.5h9.5v-4.5',
  clock: 'M8 14.25A6.25 6.25 0 1 0 8 1.75a6.25 6.25 0 0 0 0 12.5ZM8 4.75V8l2.25 1.5',
  bell: 'M4.25 11.25V7a3.75 3.75 0 0 1 7.5 0v4.25l1 1H3.25zM6.5 13.75h3',
  eye: 'M1.75 8S4 3.75 8 3.75 14.25 8 14.25 8 12 12.25 8 12.25 1.75 8 1.75 8ZM8 9.75a1.75 1.75 0 1 0 0-3.5 1.75 1.75 0 0 0 0 3.5Z',
  eyeOff:
    'M2.5 2.5l11 11M6.6 6.6a1.75 1.75 0 0 0 2.8 2.8M4.3 4.9C2.7 6 1.75 8 1.75 8S4 12.25 8 12.25c1.3 0 2.4-.45 3.3-1.1M7 3.83A5.6 5.6 0 0 1 8 3.75c4 0 6.25 4.25 6.25 4.25a11 11 0 0 1-1.6 2.15',
  plus: 'M8 3.25v9.5M3.25 8h9.5',
  target:
    'M8 14.25A6.25 6.25 0 1 0 8 1.75a6.25 6.25 0 0 0 0 12.5ZM8 10.75a2.75 2.75 0 1 0 0-5.5 2.75 2.75 0 0 0 0 5.5Z',
  warning: 'M8 2.25 1.75 13.25h12.5zM8 6.5v3M8 11.25v.01',
  external: 'M6.25 3.25h-3.5v10h10v-3.5M9.25 2.75h4v4M13 3 7.75 8.25',
  refresh: 'M13.25 8A5.25 5.25 0 1 1 11.7 4.3M13.25 2.75v3h-3',
  file: 'M4.25 1.75h5l2.5 2.5v10h-7.5zM9 1.75v2.75h2.75',
} as const;

export type IconName = keyof typeof paths;

export function Icon({
  name,
  size = 16,
  ...rest
}: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      <path d={paths[name]} />
    </svg>
  );
}

/** The mark: a feed of three lines, the middle one shorter. Used at 16, 20 and 24px. */
export function Mark({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <rect x="0.5" y="0.5" width="19" height="19" rx="5.5" fill="var(--text)" />
      <path
        d="M5.5 6.5h9M5.5 10h5.5M5.5 13.5h9"
        stroke="var(--bg)"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}
