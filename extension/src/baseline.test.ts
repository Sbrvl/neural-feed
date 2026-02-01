import { describe, expect, it } from 'vitest';
import { BASELINE_WINDOW, CALIBRATION_CLIPS, median, relativeToUsual } from './baseline';

describe('median', () => {
  it('handles odd and even lengths', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
});

describe('relativeToUsual', () => {
  const usual = Array.from({ length: 20 }, () => 0.4);

  it('calibrates until ten clips exist', () => {
    expect(relativeToUsual([0.5], usual.slice(0, 4))).toEqual({
      state: 'calibrating',
      clips: 4,
      needed: CALIBRATION_CLIPS,
    });
  });

  it('is the session mean over the median of recent clips, minus one', () => {
    const result = relativeToUsual([0.44, 0.5], usual);
    expect(result.state).toBe('ready');
    if (result.state === 'ready') expect(result.relative).toBeCloseTo(0.175);
  });

  it('only counts the last fifty clips as your usual', () => {
    const recent = [...Array.from({ length: BASELINE_WINDOW }, () => 0.5), ...usual.map(() => 0.1)];
    const result = relativeToUsual([0.5], recent);
    expect(result).toEqual({ state: 'ready', relative: 0 });
  });

  it('reports an empty session once calibrated', () => {
    expect(relativeToUsual([], usual)).toEqual({ state: 'empty' });
  });
});
