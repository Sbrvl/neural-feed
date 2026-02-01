import { describe, expect, it, vi } from 'vitest';
import { analyzerFor, targetOf } from './analyzer';

const upload = (target: string) => ({
  target,
  clipId: 'c1',
  sessionId: 's1',
  platform: 'tiktok' as const,
  recordedAt: 0,
  video: new Blob(['x']),
  attempts: 0,
  notBefore: 0,
});

describe('analyzerFor', () => {
  it('answers demo uploads with a bundled result for the same clip', async () => {
    vi.useFakeTimers();
    const pending = analyzerFor({ mode: 'demo' })(upload('demo'));
    await vi.runAllTimersAsync();
    await expect(pending).resolves.toMatchObject({ clip_id: 'c1' });
    vi.useRealTimers();
  });

  it('refuses a clip recorded for another destination', async () => {
    const server = { mode: 'server', serverUrl: 'https://b.example.test', apiKey: 'k' } as const;
    expect(targetOf(server)).toBe('https://b.example.test');
    await expect(analyzerFor(server)(upload('https://a.example.test'))).rejects.toThrow(
      'server changed',
    );
  });
});
