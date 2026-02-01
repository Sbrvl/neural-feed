import { describe, expect, it } from 'vitest';
import { activeShare, dayStart, durationParts, isExtensionId, modeRows, listJoin } from './format';

describe('dayStart', () => {
  it('starts the day at 04:00', () => {
    expect(dayStart(new Date(2026, 11, 19, 15, 30))).toBe(new Date(2026, 11, 19, 4).getTime());
  });
  it('counts the small hours towards the day before', () => {
    expect(dayStart(new Date(2026, 11, 20, 2, 10))).toBe(new Date(2026, 11, 19, 4).getTime());
  });
  it('rolls over exactly at 04:00', () => {
    expect(dayStart(new Date(2026, 11, 20, 4))).toBe(new Date(2026, 11, 20, 4).getTime());
  });
});

describe('durationParts', () => {
  it('shows minutes under an hour and hours with minutes above', () => {
    expect(durationParts(0)).toEqual([['0', 'min']]);
    expect(durationParts(59_999)).toEqual([['<1', 'min']]);
    expect(durationParts(12 * 60_000)).toEqual([['12', 'min']]);
    expect(durationParts(192 * 60_000)).toEqual([
      ['3', 'h'],
      ['12', 'min'],
    ]);
  });
});

describe('mode summaries', () => {
  it('keeps mode order and drops empty modes', () => {
    expect(modeRows({ other: 5, create: 10, watch: 0 })).toEqual([
      { mode: 'create', ms: 10 },
      { mode: 'other', ms: 5 },
    ]);
  });
  it('computes the active share', () => {
    expect(activeShare({})).toBeNull();
    expect(activeShare({ create: 30_000 })).toBeNull();
    expect(activeShare({ create: 30_000, deep_read: 10_000, communicate: 60_000 })).toBe(40);
  });
});

it('recognises extension ids', () => {
  expect(isExtensionId('abcdefghijklmnopabcdefghijklmnop')).toBe(true);
  expect(isExtensionId('abcdefghijklmnopabcdefghijklmnoz')).toBe(false);
  expect(isExtensionId('short')).toBe(false);
});

describe('listJoin', () => {
  it('joins browser names for a sentence', () => {
    expect(listJoin([])).toBe('');
    expect(listJoin(['Chrome'])).toBe('Chrome');
    expect(listJoin(['Chrome', 'Brave'])).toBe('Chrome and Brave');
    expect(listJoin(['Chrome', 'Brave', 'Edge'])).toBe('Chrome, Brave and Edge');
  });
});
