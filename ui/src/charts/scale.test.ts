import { scaleBand as d3Band, scaleLinear as d3Linear } from 'd3-scale';
import { describe, expect, it } from 'vitest';
import { scaleBand, scaleLinear } from './scale';

describe('scales', () => {
  it('match d3 linear, both ways, and on an empty domain', () => {
    const ours = scaleLinear([10, 50], [100, 0]);
    const d3 = d3Linear().domain([10, 50]).range([100, 0]);
    for (const v of [0, 10, 23.5, 50, 70]) expect(ours(v)).toBeCloseTo(d3(v));
    for (const px of [0, 37, 100]) expect(ours.invert(px)).toBeCloseTo(d3.invert(px));
    expect(scaleLinear([3, 3], [0, 10])(3)).toBe(d3Linear().domain([3, 3]).range([0, 10])(3));
  });

  it('match d3 band with inner padding', () => {
    const ours = scaleBand(24, 640, 0.18);
    const d3 = d3Band<number>()
      .domain(Array.from({ length: 24 }, (_, i) => i))
      .range([0, 640])
      .paddingInner(0.18);
    expect(ours.step).toBeCloseTo(d3.step());
    expect(ours.bandwidth).toBeCloseTo(d3.bandwidth());
    for (const i of [0, 7, 23]) expect(ours.x(i)).toBeCloseTo(d3(i) ?? NaN);
    expect(ours.x(24)).toBeUndefined();
  });
});
