import type { Mode } from '@neuralfeed/core/constants';
import { MODE_INFO, MODES, clipSpans, type DaySpan } from '../modes';

export type CardFormat = 'landscape' | 'portrait';
export const CARD_SIZE: Readonly<Record<CardFormat, readonly [number, number]>> = {
  landscape: [1200, 630],
  portrait: [1080, 1350],
};

export interface CardData {
  week: string;
  scope: string;
  active: string;
  sub: string;
  byMode: Readonly<Record<Mode, number>>;
  stats: readonly { label: string; value: string; gloss?: string }[];
  /** Seven days, Monday first, each with its strip window. */
  days: readonly { from: number; to: number; spans: readonly DaySpan[] }[];
  topics: string | null;
}

/** The tokens the card is painted with, read from the page so it follows the theme. */
export interface CardInk {
  bg: string;
  text: string;
  muted: string;
  track: string;
  font: string;
  mode: Readonly<Record<Mode, string>>;
}

export function readInk(el: Element): CardInk {
  const css = getComputedStyle(el);
  const v = (name: string) => css.getPropertyValue(name).trim();
  return {
    bg: v('--surface'),
    text: v('--text'),
    muted: v('--text-2'),
    track: v('--data-track'),
    font: css.fontFamily,
    mode: Object.fromEntries(MODES.map((m) => [m, v(`--mode-${m.replace('_', '-')}`)])) as Record<
      Mode,
      string
    >,
  };
}

const pct = (part: number, whole: number) =>
  `${String(Math.round(whole ? (part / whole) * 100 : 0))}%`;

/** Paints the share card at its exact pixel size. Pure drawing: no DOM beyond the context. */
export function drawCard(
  ctx: CanvasRenderingContext2D,
  format: CardFormat,
  data: CardData,
  ink: CardInk,
): void {
  const [w, h] = CARD_SIZE[format];
  const pad = format === 'landscape' ? 64 : 72;
  const font = (size: number, weight = 400) => `${String(weight)} ${String(size)}px ${ink.font}`;
  ctx.fillStyle = ink.bg;
  ctx.fillRect(0, 0, w, h);
  ctx.textBaseline = 'alphabetic';

  // Head: mark, name and week.
  ctx.fillStyle = ink.text;
  ctx.beginPath();
  ctx.roundRect(pad, pad, 28, 28, 8);
  ctx.fill();
  ctx.strokeStyle = ink.bg;
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  for (const [y, len] of [
    [9, 13],
    [14, 8],
    [19, 13],
  ] as const) {
    ctx.beginPath();
    ctx.moveTo(pad + 7.7, pad + y);
    ctx.lineTo(pad + 7.7 + len, pad + y);
    ctx.stroke();
  }
  ctx.font = font(22, 600);
  ctx.fillText('NeuralFeed', pad + 40, pad + 22);
  ctx.font = font(20);
  ctx.fillStyle = ink.muted;
  ctx.textAlign = 'right';
  ctx.fillText(data.week, w - pad, pad + 22);
  ctx.textAlign = 'left';

  // Hero.
  let y = pad + (format === 'landscape' ? 100 : 120);
  ctx.font = font(22, 500);
  ctx.fillText(`Active share · ${data.scope}`, pad, y);
  y += format === 'landscape' ? 112 : 132;
  ctx.fillStyle = ink.text;
  ctx.font = font(format === 'landscape' ? 120 : 140, 600);
  ctx.fillText(data.active, pad - 4, y);
  y += 44;
  ctx.font = font(24);
  ctx.fillStyle = ink.muted;
  ctx.fillText(data.sub, pad, y);

  // Modes: a bar, then a legend that wraps.
  y += 40;
  const total = MODES.reduce((a, m) => a + data.byMode[m], 0);
  let x = pad;
  const barW = w - pad * 2;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(pad, y, barW, 20, 6);
  ctx.clip();
  ctx.fillStyle = ink.track;
  ctx.fillRect(pad, y, barW, 20);
  for (const m of MODES) {
    const part = total ? (data.byMode[m] / total) * barW : 0;
    ctx.fillStyle = ink.mode[m];
    ctx.fillRect(x, y, part, 20);
    x += part;
  }
  ctx.restore();
  y += 52;
  x = pad;
  ctx.font = font(18);
  for (const m of MODES) {
    const label = `${MODE_INFO[m].name} ${pct(data.byMode[m], total)}`;
    const lw = 22 + ctx.measureText(label).width + 28;
    if (x + lw > w - pad) {
      x = pad;
      y += 30;
    }
    ctx.fillStyle = ink.mode[m];
    ctx.beginPath();
    ctx.roundRect(x, y - 13, 12, 12, 3);
    ctx.fill();
    ctx.fillStyle = ink.text;
    ctx.fillText(label, x + 20, y);
    x += lw;
  }

  // Portrait: the week as strips.
  if (format === 'portrait') {
    y += 48;
    const rowH = 40;
    const gap = 14;
    const labelW = 56;
    const names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    data.days.forEach((day, i) => {
      const top = y + i * (rowH + gap);
      ctx.fillStyle = ink.muted;
      ctx.font = font(18);
      ctx.fillText(names[i] ?? '', pad, top + rowH / 2 + 6);
      const left = pad + labelW;
      const span = w - pad - left;
      ctx.fillStyle = ink.track;
      ctx.beginPath();
      ctx.roundRect(left, top, span, rowH, 6);
      ctx.fill();
      const len = day.to - day.from;
      for (const s of clipSpans(day.spans, day.from, day.to)) {
        ctx.fillStyle = ink.mode[s.mode];
        ctx.fillRect(
          left + ((s.start - day.from) / len) * span,
          top,
          Math.max(1, ((s.end - s.start) / len) * span),
          rowH,
        );
      }
    });
    y += 7 * (rowH + gap) + 10;
  }

  // Stats in columns.
  y = format === 'landscape' ? h - pad - 110 : Math.max(y + 40, h - pad - 170);
  const stats = data.topics
    ? [...data.stats, { label: 'Top topics', value: data.topics }]
    : data.stats;
  const colW = (w - pad * 2) / stats.length;
  stats.forEach((s, i) => {
    const cx = pad + i * colW;
    ctx.fillStyle = ink.muted;
    ctx.font = font(18, 500);
    ctx.fillText(s.label, cx, y);
    ctx.fillStyle = ink.text;
    ctx.font = font(s.label === 'Top topics' ? 22 : 44, 600);
    ctx.fillText(s.value, cx, y + (s.label === 'Top topics' ? 36 : 52), colW - 16);
    if (s.gloss) {
      ctx.fillStyle = ink.muted;
      ctx.font = font(15);
      ctx.fillText(s.gloss, cx, y + 78, colW - 16);
    }
  });

  ctx.fillStyle = ink.muted;
  ctx.font = font(18);
  ctx.fillText('Measured privately on my own device', pad, h - pad + 12);
}
