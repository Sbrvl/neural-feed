import { describe, expect, it } from 'vitest';
import * as core from '@neuralfeed/core/domain';
import { isActiveMode, MODE_INFO, MODES, modeColor, msByMode } from './modes';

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

  it('sums span minutes into ms per mode', () => {
    const totals = msByMode([
      { start: 300, end: 330, mode: 'create', site: 'github.com' },
      { start: 330, end: 340, mode: 'scroll', site: 'x.com' },
      { start: 400, end: 405, mode: 'create', site: 'github.com' },
    ]);
    expect(totals.create).toBe(35 * 60_000);
    expect(totals.scroll).toBe(10 * 60_000);
    expect(totals.watch).toBe(0);
  });
});
