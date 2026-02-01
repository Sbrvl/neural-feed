import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { trackingSettings } from '../../background/tracking-item';

vi.mock('../../protocol', () => ({ sendMessage: vi.fn(() => Promise.resolve()) }));
const { sendMessage } = await import('../../protocol');
const { excludeSite, includeSite } = await import('./platforms');

beforeEach(() => {
  fakeBrowser.reset();
  vi.mocked(sendMessage).mockClear();
});

describe('excludeSite', () => {
  it('deletes the recorded time before saving the exclusion', async () => {
    let excludedWhenForgetting: readonly string[] = [];
    vi.mocked(sendMessage).mockImplementationOnce(async () => {
      excludedWhenForgetting = (await trackingSettings.getValue()).excludedDomains;
    });
    await excludeSite('news.example');
    expect(sendMessage).toHaveBeenCalledWith('forgetDomain', 'news.example');
    expect(excludedWhenForgetting).toEqual([]);
    expect((await trackingSettings.getValue()).excludedDomains).toEqual(['news.example']);
    await includeSite('news.example');
    expect((await trackingSettings.getValue()).excludedDomains).toEqual([]);
  });

  it('keeps tracking the site when the delete fails, and says so', async () => {
    vi.mocked(sendMessage).mockRejectedValueOnce(new Error('background gone'));
    await expect(excludeSite('news.example')).rejects.toThrow('background gone');
    expect((await trackingSettings.getValue()).excludedDomains).toEqual([]);
  });
});
