import { describe, expect, it } from 'vitest';
import { p95, regressionLimit } from './perf-budget';

describe('regressionLimit', () => {
  it('allows 20% over a baseline of a few milliseconds', () => {
    expect(regressionLimit(4)).toBeCloseTo(4.8);
  });

  it('allows at least 0.05 ms over a sub-millisecond baseline', () => {
    expect(regressionLimit(0.02)).toBeCloseTo(0.07);
  });
});

describe('p95', () => {
  it('takes the nearest-rank 95th percentile of sorted samples', () => {
    const samples = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(p95(samples)).toBe(95);
    expect(p95([7])).toBe(7);
  });

  it('refuses an empty sample', () => {
    expect(() => p95([])).toThrow();
  });
});
