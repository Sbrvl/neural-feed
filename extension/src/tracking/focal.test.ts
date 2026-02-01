import { describe, expect, it } from 'vitest';
import { pickFocal } from './focal';

const VH = 1_000;

describe('pickFocal', () => {
  it('picks the item filling most of the central band', () => {
    expect(
      pickFocal(
        [
          { top: -100, bottom: 400 },
          { top: 400, bottom: 1_000 },
        ],
        VH,
      ),
    ).toBe(1);
  });

  it('needs half an item on screen, or half the screen for a tall item', () => {
    expect(pickFocal([{ top: 600, bottom: 1_600 }], VH)).toBe(-1);
    expect(pickFocal([{ top: -2_000, bottom: 600 }], VH)).toBe(0);
    expect(pickFocal([{ top: -2_000, bottom: 400 }], VH)).toBe(-1);
  });

  it('ignores empty and off-band items and breaks ties by order', () => {
    expect(pickFocal([{ top: 0, bottom: 0 }], VH)).toBe(-1);
    expect(pickFocal([{ top: 0, bottom: 200 }], VH)).toBe(-1);
    expect(
      pickFocal(
        [
          { top: 250, bottom: 500 },
          { top: 500, bottom: 750 },
        ],
        VH,
      ),
    ).toBe(0);
    expect(pickFocal([], VH)).toBe(-1);
  });
});
