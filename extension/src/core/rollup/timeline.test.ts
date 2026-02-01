import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { FOCUS_BLOCK_MS, FOCUS_GAP_MS, MODES, type Mode } from '../domain';
import {
  countSwitches,
  detectFocusBlocks,
  normaliseTimeline,
  SWITCH_MAX_GAP_MS,
  SWITCH_MIN_DWELL_MS,
  type TimelineSegment,
} from './timeline';

const MINUTE = 60_000;

function segment(
  startMinute: number,
  minutes: number,
  mode: Mode,
  site = 'example.com',
): TimelineSegment {
  const startedAt = startMinute * MINUTE;
  const endedAt = startedAt + minutes * MINUTE;
  return { scope: 'web', site, mode, startedAt, endedAt, attendedMs: endedAt - startedAt };
}

describe('normaliseTimeline', () => {
  it('sorts, trims overlaps and drops empty segments', () => {
    const timeline = normaliseTimeline([
      segment(10, 5, 'create'),
      segment(0, 12, 'deep_read'),
      segment(1, 2, 'learn'),
      { ...segment(30, 1, 'other'), attendedMs: 0 },
    ]);
    expect(
      timeline.map((s) => [
        s.mode,
        s.startedAt / MINUTE,
        s.endedAt / MINUTE,
        s.attendedMs / MINUTE,
      ]),
    ).toEqual([
      ['deep_read', 0, 12, 12],
      ['create', 12, 15, 3],
    ]);
  });

  it('orders segments with the same interval by site', () => {
    const timeline = normaliseTimeline([
      segment(0, 1, 'other', 'b.com'),
      segment(0, 1, 'other', 'a.com'),
    ]);
    expect(timeline.map((s) => s.site)).toEqual(['a.com']);
  });
});

describe('countSwitches', () => {
  it('counts changes of site or mode, in the scope switched to', () => {
    const timeline = [
      segment(0, 5, 'create', 'docs.google.com'),
      segment(5, 5, 'create', 'docs.google.com'),
      segment(10, 1, 'communicate', 'mail.google.com'),
      { ...segment(11, 3, 'scroll', 'x.com'), scope: 'x' as const },
      segment(14, 2, 'scroll', 'news.example'),
    ];
    expect(Object.fromEntries(countSwitches(timeline))).toEqual({ web: 2, x: 1 });
  });

  it('ignores a flicker shorter than SWITCH_MIN_DWELL_MS, even many times over', () => {
    const flicker = (start: number) =>
      segment(start, SWITCH_MIN_DWELL_MS / MINUTE / 3, 'communicate', 'mail.google.com');
    const timeline = [segment(0, 10, 'create', 'docs.google.com')];
    for (let i = 0; i < 20; i++) {
      timeline.push(flicker(10 + i), segment(10 + i + 0.2, 0.8, 'create', 'docs.google.com'));
    }
    expect(countSwitches(timeline).size).toBe(0);
  });

  it('counts a change once the new stretch holds SWITCH_MIN_DWELL_MS, summed over its segments', () => {
    const timeline = [
      segment(0, 10, 'create', 'docs.google.com'),
      segment(10, 0.25, 'communicate', 'mail.google.com'),
      segment(10.25, 0.25, 'communicate', 'mail.google.com'),
      segment(10.5, 5, 'create', 'docs.google.com'),
    ];
    expect(Object.fromEntries(countSwitches(timeline))).toEqual({ web: 2 });
  });

  it('treats a change after a long pause as a fresh start', () => {
    const timeline = [
      segment(0, 5, 'create'),
      { ...segment(5, 5, 'learn'), startedAt: 5 * MINUTE + SWITCH_MAX_GAP_MS },
    ];
    expect(countSwitches(timeline).size).toBe(0);
  });
});

describe('detectFocusBlocks', () => {
  it('finds 25 minutes in one mode across short breaks', () => {
    const blocks = detectFocusBlocks([
      segment(0, 15, 'create'),
      segment(15, 0.5, 'communicate'),
      segment(15.5, 12, 'create', 'github.com'),
    ]);
    expect(blocks).toEqual([
      { mode: 'create', scope: 'web', startedAt: 0, endedAt: 27.5 * MINUTE, ms: 27 * MINUTE },
    ]);
  });

  it('counts only creating, deep reading and learning (D39)', () => {
    expect(detectFocusBlocks([segment(0, 60, 'watch'), segment(60, 60, 'scroll')])).toEqual([]);
  });

  it('ends a block at a break of FOCUS_GAP_MS or more', () => {
    const blocks = detectFocusBlocks([
      segment(0, 20, 'create'),
      segment(20, FOCUS_GAP_MS / MINUTE, 'communicate'),
      segment(21, 20, 'create'),
    ]);
    expect(blocks).toEqual([]);
  });

  it('ends a block at an idle gap of FOCUS_GAP_MS or more', () => {
    expect(detectFocusBlocks([segment(0, 20, 'learn'), segment(21, 20, 'learn')])).toEqual([]);
    expect(detectFocusBlocks([segment(0, 20, 'learn'), segment(20.9, 20, 'learn')])).toHaveLength(
      1,
    );
  });

  it('starts a new candidate inside a run that was too short from its start', () => {
    const blocks = detectFocusBlocks([
      segment(0, 10, 'scroll'),
      segment(10, 2, 'deep_read'),
      segment(12, 30, 'deep_read'),
    ]);
    expect(blocks.map((block) => [block.mode, block.startedAt / MINUTE])).toEqual([
      ['deep_read', 10],
    ]);
  });

  it('handles a long day of short segments quickly', () => {
    const timeline = Array.from({ length: 50_000 }, (_, i) =>
      segment(i * 0.1, 0.1, i % 50 === 0 ? 'communicate' : 'create'),
    );
    const started = Date.now();
    expect(detectFocusBlocks(timeline).length).toBe(1);
    expect(Date.now() - started).toBeLessThan(500);
  });

  it('never returns overlapping blocks, each at least FOCUS_BLOCK_MS in its mode', async () => {
    await fc.assert(
      fc.property(
        fc.array(
          fc.record({
            gapSeconds: fc.integer({ min: 0, max: 120 }),
            seconds: fc.integer({ min: 1, max: 20 * 60 }),
            mode: fc.constantFrom(...MODES.slice(0, 3)),
          }),
          { maxLength: 120 },
        ),
        (steps) => {
          let at = 0;
          const timeline = steps.map((step) => {
            at += step.gapSeconds * 1_000;
            const made: TimelineSegment = {
              scope: 'web',
              site: 'example.com',
              mode: step.mode,
              startedAt: at,
              endedAt: at + step.seconds * 1_000,
              attendedMs: step.seconds * 1_000,
            };
            at = made.endedAt;
            return made;
          });
          const blocks = detectFocusBlocks(normaliseTimeline(timeline));
          blocks.forEach((block, index) => {
            expect(block.ms).toBeGreaterThanOrEqual(FOCUS_BLOCK_MS);
            expect(block.ms).toBeLessThanOrEqual(block.endedAt - block.startedAt);
            const next = blocks[index + 1];
            if (next !== undefined) expect(next.startedAt).toBeGreaterThanOrEqual(block.endedAt);
          });
        },
      ),
    );
  });
});
