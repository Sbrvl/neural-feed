import type { SVGProps } from 'react';

/* 16px icons on a 16px grid, 1.5px stroke, round caps: the design system's set. */
const paths = {
  week: 'M2.75 4.75h10.5v8.5H2.75zM2.75 7.25h10.5M5.5 2.75v3M10.5 2.75v3',
  feeds: 'M2.75 3.75h10.5M2.75 8h10.5M2.75 12.25h6.5',
  clock: 'M8 14.25A6.25 6.25 0 1 0 8 1.75a6.25 6.25 0 0 0 0 12.5ZM8 4.75V8l2.25 1.5',
  target:
    'M8 14.25A6.25 6.25 0 1 0 8 1.75a6.25 6.25 0 0 0 0 12.5ZM8 10.75a2.75 2.75 0 1 0 0-5.5 2.75 2.75 0 0 0 0 5.5Z',
  settings: 'M2.75 4.5h6.5M12.25 4.5h1M2.75 11.5h1M6.75 11.5h6.5M9.25 3v3M3.75 10v3',
  chevronLeft: 'M9.75 3.75 5.5 8l4.25 4.25',
  arrowUpRight: 'M5 11 11 5M5.75 5H11v5.25',
  pause: 'M5.75 3.25v9.5M10.25 3.25v9.5',
  play: 'M5 3.5v9l7.5-4.5z',
  lock: 'M4.25 7.25h7.5v6h-7.5zM5.75 7.25V5.5a2.25 2.25 0 0 1 4.5 0v1.75',
  check: 'M3.25 8.5 6.5 11.75l6.25-7.5',
  close: 'M4 4l8 8M12 4l-8 8',
  plus: 'M8 3.25v9.5M3.25 8h9.5',
  warning: 'M8 2.25 1.75 13.25h12.5zM8 6.5v3M8 11.25v.01',
  link: 'M6.75 9.25a2.75 2.75 0 0 0 3.9 0l2-2a2.75 2.75 0 0 0-3.9-3.9l-.75.75M9.25 6.75a2.75 2.75 0 0 0-3.9 0l-2 2a2.75 2.75 0 0 0 3.9 3.9l.75-.75',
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

/** The mark: a feed of three lines, the middle one shorter. */
export function Mark({ size = 18 }: { size?: number }) {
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
