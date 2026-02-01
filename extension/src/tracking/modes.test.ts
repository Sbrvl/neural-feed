import { describe, expect, it } from 'vitest';
import { createModeLedger, decideMode, DEEP_READ_AFTER_MS, type ModeSignals } from './modes';

const quiet: ModeSignals = {
  typing: false,
  watching: false,
  feed: false,
  longText: false,
  readingPace: false,
  category: null,
};

describe('decideMode', () => {
  it('ranks create, watch, scroll, deep read, learn, communicate, other', () => {
    const all = {
      ...quiet,
      typing: true,
      watching: true,
      feed: true,
      longText: true,
      readingPace: true,
    };
    expect(decideMode(all).mode).toBe('create');
    expect(decideMode({ ...all, typing: false }).mode).toBe('watch');
    expect(decideMode({ ...all, typing: false, watching: false }).mode).toBe('scroll');
    expect(decideMode({ ...quiet, longText: true, readingPace: true }).mode).toBe('deep_read');
    expect(decideMode({ ...quiet, longText: true }).mode).toBe('other');
    expect(decideMode({ ...quiet, category: 'learning' }).mode).toBe('learn');
    expect(decideMode({ ...quiet, category: 'communication' }).mode).toBe('communicate');
    expect(decideMode({ ...quiet, category: 'news' }).mode).toBe('other');
  });
});

describe('mode ledger', () => {
  const read = decideMode({ ...quiet, longText: true, readingPace: true });

  it('merges contiguous time and splits at gaps and mode changes', () => {
    const ledger = createModeLedger();
    ledger.add({ mode: 'other' }, 0, 250);
    ledger.add({ mode: 'other' }, 250, 500);
    ledger.add({ mode: 'other' }, 600, 700);
    ledger.add({ mode: 'create' }, 700, 900);
    ledger.add({ mode: 'create' }, 900, 900);
    expect(ledger.take(10)).toEqual([
      { mode: 'other', startedAt: 0, endedAt: 500 },
      { mode: 'other', startedAt: 600, endedAt: 700 },
      { mode: 'create', startedAt: 700, endedAt: 900 },
    ]);
    expect(ledger.take(10)).toBeNull();
  });

  it('holds candidate time, and everything after it, until the threshold', () => {
    const ledger = createModeLedger();
    ledger.add({ mode: 'other' }, 0, 1_000);
    ledger.add(read, 1_000, DEEP_READ_AFTER_MS);
    ledger.add({ mode: 'create' }, DEEP_READ_AFTER_MS, DEEP_READ_AFTER_MS + 500);
    expect(ledger.take(10)).toEqual([{ mode: 'other', startedAt: 0, endedAt: 1_000 }]);
    expect(ledger.take(10)).toBeNull();
    ledger.add(read, DEEP_READ_AFTER_MS + 500, DEEP_READ_AFTER_MS + 1_500);
    expect(ledger.take(10)).toEqual([
      { mode: 'deep_read', startedAt: 1_000, endedAt: DEEP_READ_AFTER_MS },
      { mode: 'create', startedAt: DEEP_READ_AFTER_MS, endedAt: DEEP_READ_AFTER_MS + 500 },
      {
        mode: 'deep_read',
        startedAt: DEEP_READ_AFTER_MS + 500,
        endedAt: DEEP_READ_AFTER_MS + 1_500,
      },
    ]);
  });

  it('turns held time into other when the page ends, and hands out at most max segments', () => {
    const ledger = createModeLedger();
    ledger.add({ mode: 'create' }, 0, 1_000);
    ledger.add(decideMode({ ...quiet, category: 'reference' }), 1_000, 2_000);
    ledger.add({ mode: 'other' }, 2_000, 3_000);
    ledger.endPage();
    expect(ledger.take(1)).toEqual([{ mode: 'create', startedAt: 0, endedAt: 1_000 }]);
    expect(ledger.take(1)).toEqual([{ mode: 'other', startedAt: 1_000, endedAt: 3_000 }]);
  });
});
