import { describe, expect, it } from 'vitest';
import { sampleHistory } from '../../demo/history';
import { buildModel, filterSessions } from './model';

const model = buildModel(sampleHistory(Date.UTC(2026, 11, 19, 12)));

describe('dashboard model', () => {
  it('compares every session with the same usual once calibrated', () => {
    expect(model.sessions).toHaveLength(6);
    expect(model.usual.length).toBe(Math.min(50, model.clipCount));
    expect(model.sessions.every((s) => s.relative.state === 'ready')).toBe(true);
  });

  it('filters by platform and by every search word', () => {
    expect(filterSessions(model.sessions, '', 'instagram')).toHaveLength(2);
    expect(filterSessions(model.sessions, 'tiktok', 'all')).toHaveLength(3);
    expect(filterSessions(model.sessions, 'tiktok balanced', 'all').length).toBeLessThanOrEqual(3);
    expect(filterSessions(model.sessions, 'nothing-matches', 'all')).toEqual([]);
  });
});
