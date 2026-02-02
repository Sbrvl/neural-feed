import { describe, expect, it } from 'vitest';
import serviceExample from './service-example.json';
import { analysisResultSchema } from './schema';

// service-example.json is a copy of service/examples/analysis_result.json, which the service
// regenerates from its Pydantic models. Copy it again whenever the service contract changes.
describe('API contract', () => {
  it('accepts the service example result without dropping or changing a field', () => {
    expect(analysisResultSchema.parse(serviceExample)).toEqual(serviceExample);
  });
});
