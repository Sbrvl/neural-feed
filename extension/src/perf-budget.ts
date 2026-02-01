import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect } from 'vitest';

/** Stored baselines for the benches and bundle sizes, at the repo root (D45). */
const BASELINES = join(import.meta.dirname, '..', '..', 'perf', 'baselines.json');
/** The last run's numbers, for CI logs and docs/performance.md; not committed. */
const RESULTS = join(import.meta.dirname, '..', '..', 'perf', 'results', 'bench.json');
/** A median more than this many times its baseline is a regression, even within budget. */
export const BASELINE_TOLERANCE = 1.2;

export interface BenchBaseline {
  p95Ms: number;
  medianMs: number;
}

interface Baselines {
  bench: Record<string, BenchBaseline>;
}

/** The p95 of sorted samples, nearest rank. */
export function p95(sorted: readonly number[]): number {
  const value = sorted[Math.ceil(sorted.length * 0.95) - 1];
  if (value === undefined) throw new Error('A bench needs at least one sample.');
  return value;
}

function record(path: string, empty: Baselines, name: string, measured: BenchBaseline): void {
  const data = existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Baselines) : empty;
  data.bench[name] = measured;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`);
}

/**
 * Checks a bench against its budget (spec section 18), on the p95 where the spec names it and
 * on the median otherwise, and its median against the stored baseline with BASELINE_TOLERANCE:
 * the median, because a shared CI runner's tail is noisy. PERF_UPDATE=1 also records the run as
 * the new baseline.
 */
export function expectWithinBudget(
  name: string,
  latency: { samples?: readonly number[] | undefined; p50: number },
  budget: { ms: number; on: 'p95' | 'median' },
): BenchBaseline {
  const measured = {
    p95Ms: Number(p95(latency.samples ?? []).toFixed(3)),
    medianMs: Number(latency.p50.toFixed(3)),
  };
  record(RESULTS, { bench: {} }, name, measured);
  if (process.env.PERF_UPDATE === '1') record(BASELINES, { bench: {} }, name, measured);
  const baselines = JSON.parse(readFileSync(BASELINES, 'utf8')) as Baselines;
  const value = budget.on === 'p95' ? measured.p95Ms : measured.medianMs;
  expect(value, `${name}: ${budget.on} over the ${budget.ms} ms budget`).toBeLessThanOrEqual(
    budget.ms,
  );
  const baseline = baselines.bench[name];
  expect(baseline, `${name}: no baseline; run pnpm bench:update`).toBeDefined();
  if (baseline !== undefined)
    expect(
      measured.medianMs,
      `${name}: median regressed past ${BASELINE_TOLERANCE}x its ${baseline.medianMs} ms baseline`,
    ).toBeLessThanOrEqual(baseline.medianMs * BASELINE_TOLERANCE);
  return measured;
}
