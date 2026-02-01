import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import { ingest } from './ingest';

describe('ingest', () => {
  it('accepts a valid batch and counts its events', () => {
    const batch = {
      platform: 'youtube',
      sentAt: 2_000,
      events: [
        { type: 'page', state: 'feed', surfaceSource: 'suggested', at: 1_000 },
        { type: 'expand', impressionId: 'imp-1', at: 1_500 },
      ],
    };
    expect(ingest(batch)).toEqual({ accepted: 2 });
  });

  it('rejects anything else', () => {
    expect(() => ingest({ platform: 'youtube', sentAt: 0, events: [] })).toThrow(ZodError);
    expect(() => ingest('not a batch')).toThrow(ZodError);
  });
});
