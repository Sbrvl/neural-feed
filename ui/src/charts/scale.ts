/** The two d3-scale shapes the charts use, without the library (spec §18). */

/** Maps [d0, d1] onto [r0, r1]; an empty domain maps to the middle, as d3 does. */
export function scaleLinear(
  [d0, d1]: readonly [number, number],
  [r0, r1]: readonly [number, number],
): ((v: number) => number) & { invert: (px: number) => number } {
  const t = (v: number) => (d1 === d0 ? 0.5 : (v - d0) / (d1 - d0));
  const f = (v: number) => r0 + (r1 - r0) * t(v);
  f.invert = (px: number) => (r1 === r0 ? d0 : d0 + ((d1 - d0) * (px - r0)) / (r1 - r0));
  return f;
}

/** n equal bands across [0, width] with padding between them only; outside 0..n-1 is undefined. */
export function scaleBand(n: number, width: number, paddingInner: number) {
  const step = width / Math.max(1, n - paddingInner);
  return {
    step,
    bandwidth: step * (1 - paddingInner),
    x: (i: number) => (Number.isInteger(i) && i >= 0 && i < n ? i * step : undefined),
  };
}
