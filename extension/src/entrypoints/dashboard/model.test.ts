import { describe, expect, it } from 'vitest';
import { sampleHistory } from '../../demo/history';
import { buildModel, filterSessions, pickSession } from './model';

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

  it('shows the detail of a session the filters show, never a hidden one', () => {
    const tiktok = model.sessions.find((s) => s.platform === 'tiktok');
    const instagram = filterSessions(model.sessions, '', 'instagram');
    expect(pickSession(instagram, tiktok?.sessionId)?.platform).toBe('instagram');
    expect(pickSession([], tiktok?.sessionId)).toBeUndefined();
  });

  it('has no usual share until ten clips set it', () => {
    expect(buildModel(sampleHistory(Date.UTC(2026, 11, 19, 12)).slice(0, 4)).usualShare).toBeNull();
    expect(model.usualShare).toBeGreaterThan(0);
  });
});
