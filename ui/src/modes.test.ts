import { describe, expect, it } from 'vitest';
import * as core from '@neuralfeed/core/domain';
import { isActiveMode, MODE_INFO, MODES, modeColor, clipSpans, msByMode } from './modes';

describe('modes', () => {
  it('names every mode and maps it to its token', () => {
    for (const m of MODES) expect(MODE_INFO[m].name).not.toBe('');
    expect(modeColor('deep_read')).toBe('var(--mode-deep-read)');
    expect(modeColor('scroll')).toBe('var(--mode-scroll)');
  });

  it('matches the core modes and active modes', () => {
    expect(MODES).toEqual(core.MODES);
    expect(MODES.filter(isActiveMode)).toEqual(core.ACTIVE_MODES);
  });

  it('sums span lengths per mode', () => {
    const m = 60_000;
    const totals = msByMode([
      { start: 300 * m, end: 330 * m, mode: 'create', site: 'github.com' },
      { start: 330 * m, end: 340 * m, mode: 'scroll', site: 'x.com' },
      { start: 400 * m, end: 405 * m, mode: 'create', site: 'github.com' },
    ]);
    expect(totals.create).toBe(35 * m);
    expect(totals.scroll).toBe(10 * m);
    expect(totals.watch).toBe(0);
  });

  it('clips spans to a window and drops what falls outside', () => {
    const spans = [
      { start: 0, end: 10, mode: 'create' as const, site: 'a' },
      { start: 20, end: 30, mode: 'scroll' as const, site: 'b' },
    ];
    expect(clipSpans(spans, 5, 25)).toEqual([
      { start: 5, end: 10, mode: 'create', site: 'a' },
      { start: 20, end: 25, mode: 'scroll', site: 'b' },
    ]);
    expect(clipSpans(spans, 10, 20)).toEqual([]);
  });
});
