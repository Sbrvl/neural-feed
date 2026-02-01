import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import { ingest } from './ingest';

describe('ingest', () => {
  it('accepts a valid batch and counts its events', () => {
    const batch = {
      id: 'batch-1',
      scope: 'youtube',
      sentAt: 2_000,
      events: [
        { type: 'page', id: 'p-1', state: 'feed', surfaceSource: 'suggested', at: 1_000 },
        { type: 'page', id: 'p-2', state: 'hidden', surfaceSource: 'suggested', at: 1_500 },
      ],
    };
    expect(ingest(batch)).toEqual({ accepted: 2 });
  });

  it('rejects anything else', () => {
    expect(() => ingest({ scope: 'youtube', sentAt: 0, events: [] })).toThrow(ZodError);
    expect(() => ingest('not a batch')).toThrow(ZodError);
  });
});
