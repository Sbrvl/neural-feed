import { describe, expect, it } from 'vitest';
import { MODES } from '../modes';
import { drawCard, type CardData, type CardInk } from './share-card';

/** A 2D context that records the text it is asked to draw. */
function recorder() {
  const texts: string[] = [];
  const noop = () => undefined;
  const ctx = new Proxy(
    { texts },
    {
      get: (target, prop) => {
        if (prop === 'fillText') return (t: string) => texts.push(t);
        if (prop === 'measureText') return (t: string) => ({ width: t.length * 9 });
        if (prop === 'texts') return target.texts;
        return noop;
      },
      set: () => true,
    },
  );
  return { ctx: ctx as unknown as CanvasRenderingContext2D, texts };
}

const ink: CardInk = {
  bg: '#fff',
  text: '#000',
  muted: '#555',
  track: '#eee',
  font: 'sans-serif',
  mode: Object.fromEntries(MODES.map((m) => [m, '#123'])) as CardInk['mode'],
};
const data: CardData = {
  week: 'Week 51 · 14 – 20 Dec, 2026',
  scope: 'in Chrome',
  active: '42%',
  sub: 'of time on screen went to creating, deep reading and learning.',
  byMode: {
    ...Object.fromEntries(MODES.map((m) => [m, 0])),
    create: 3,
    scroll: 1,
  } as CardData['byMode'],
  stats: [{ label: 'Focus blocks', value: '9' }],
  days: [],
  topics: null,
};

describe('drawCard', () => {
  it('paints the figure, the mode shares and the stats', () => {
    const { ctx, texts } = recorder();
    drawCard(ctx, 'landscape', data, ink);
    expect(texts).toEqual(
      expect.arrayContaining(['42%', 'Create 75%', 'Scroll 25%', 'Focus blocks', '9']),
    );
    expect(texts).not.toContain('Top topics');
  });
  it('adds topics only when asked', () => {
    const { ctx, texts } = recorder();
    drawCard(ctx, 'portrait', { ...data, topics: 'Science, Travel' }, ink);
    expect(texts).toEqual(expect.arrayContaining(['Top topics', 'Science, Travel']));
  });
});
