import { describe, expect, it } from 'vitest';
import { analysisResultSchema } from '../api/schema';
import { DEMO_RESULTS, demoResult } from './fixtures';

describe('demo fixtures', () => {
  it('ships twelve results that satisfy the API contract', () => {
    expect(DEMO_RESULTS).toHaveLength(12);
    for (const result of DEMO_RESULTS) expect(analysisResultSchema.parse(result)).toEqual(result);
  });

  it('computes sensory share from the visual and somatomotor networks', () => {
    for (const { networks, sensory_share } of DEMO_RESULTS) {
      const total = Object.values(networks).reduce((sum, value) => sum + value, 0);
      expect(sensory_share).toBeCloseTo((networks.visual + networks.somatomotor) / total, 3);
    }
  });

  it('carries the id of the clip it stands in for', () => {
    expect(demoResult('clip-1', 13)).toMatchObject({ clip_id: 'clip-1' });
  });
});
