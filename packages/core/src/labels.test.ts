import { describe, expect, it } from 'vitest';
import { FORMATS, MODES, PLATFORMS } from './domain';
import {
  FORMAT_LABELS,
  formatDuration,
  formatShare,
  listPhrase,
  MODE_LABELS,
  PLATFORM_LABELS,
} from './labels';

describe('labels', () => {
  it('name every mode, platform and format', () => {
    expect(Object.keys(MODE_LABELS).sort()).toEqual([...MODES].sort());
    expect(Object.keys(PLATFORM_LABELS).sort()).toEqual([...PLATFORMS].sort());
    expect(Object.keys(FORMAT_LABELS).sort()).toEqual([...FORMATS].sort());
  });
});

describe('formatDuration', () => {
  it('rounds to the minute and uses hours past an hour', () => {
    expect(formatDuration(0)).toBe('under 1 min');
    expect(formatDuration(29_999)).toBe('under 1 min');
    expect(formatDuration(30_000)).toBe('1 min');
    expect(formatDuration(45 * 60_000)).toBe('45 min');
    expect(formatDuration(3 * 3_600_000)).toBe('3 h');
    expect(formatDuration(80 * 60_000)).toBe('1 h 20 min');
  });
});

describe('formatShare and listPhrase', () => {
  it('format shares and lists', () => {
    expect(formatShare(0.324)).toBe('32%');
    expect(listPhrase([])).toBe('');
    expect(listPhrase(['a'])).toBe('a');
    expect(listPhrase(['a', 'b'])).toBe('a and b');
    expect(listPhrase(['a', 'b', 'c'])).toBe('a, b and c');
  });
});
