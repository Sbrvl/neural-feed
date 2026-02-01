import { describe, expect, it } from 'vitest';
import { analysisResultSchema } from '../api/schema';
import { groupSessions } from '../sessions';
import { sampleHistory } from './history';

describe('sampleHistory', () => {
  const now = Date.UTC(2026, 11, 19, 12);
  const clips = sampleHistory(now);

  it('spans six past sessions with valid results', () => {
    expect(groupSessions(clips)).toHaveLength(6);
    expect(clips.every((clip) => clip.recordedAt < now)).toBe(true);
    for (const clip of clips) analysisResultSchema.parse(clip.result);
  });

  it('is enough to finish calibration', () => {
    expect(clips.length).toBeGreaterThanOrEqual(10);
  });
});
