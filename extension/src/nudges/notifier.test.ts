import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  chromeNotifier,
  dashboardUrl,
  nativeNotifierStub,
  routedNotifier,
  type Nudge,
} from './notifier';

const nudge: Nudge = {
  id: 'n1',
  title: 'Reminder',
  body: '14:00 weekdays: stretch.',
  route: 'today',
};

beforeEach(() => {
  fakeBrowser.reset();
});

describe('routedNotifier', () => {
  const setup = (
    connected: boolean,
    nativeFails = false,
    privacy: 'details' | 'generic' = 'details',
  ) => {
    const chrome = { show: vi.fn(() => Promise.resolve()) };
    const native = {
      show: vi.fn(() => (nativeFails ? Promise.reject(new Error('gone')) : Promise.resolve())),
    };
    const notifier = routedNotifier({
      chrome,
      native,
      connected: () => Promise.resolve(connected),
      privacy: () => Promise.resolve(privacy),
    });
    return { chrome, native, notifier };
  };

  it('uses Chrome while the Mac app is not connected', async () => {
    const { chrome, native, notifier } = setup(false);
    await notifier.show(nudge);
    expect(chrome.show).toHaveBeenCalledWith(nudge);
    expect(native.show).not.toHaveBeenCalled();
  });

  it('routes to the Mac app while it is connected', async () => {
    const { chrome, native, notifier } = setup(true);
    await notifier.show(nudge);
    expect(native.show).toHaveBeenCalledWith(nudge);
    expect(chrome.show).not.toHaveBeenCalled();
  });

  it('says only "NeuralFeed reminder" under generic notification privacy', async () => {
    for (const connected of [false, true]) {
      const { chrome, native, notifier } = setup(connected, false, 'generic');
      await notifier.show(nudge);
      expect([...chrome.show.mock.calls, ...native.show.mock.calls]).toEqual([
        [{ id: 'n1', title: 'NeuralFeed', body: 'NeuralFeed reminder', route: 'today' }],
      ]);
    }
  });

  it('falls back to Chrome when the app cannot be reached', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { chrome, notifier } = setup(true, true);
    await notifier.show(nudge);
    expect(chrome.show).toHaveBeenCalledWith(nudge);
    expect(warn).toHaveBeenCalled();
  });

  it('falls back from the stub the bridge has yet to fill', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const chrome = { show: vi.fn(() => Promise.resolve()) };
    await routedNotifier({
      chrome,
      native: nativeNotifierStub,
      connected: () => Promise.resolve(true),
      privacy: () => Promise.resolve('details'),
    }).show(nudge);
    expect(chrome.show).toHaveBeenCalledWith(nudge);
  });
});

describe('chromeNotifier', () => {
  it('shows a basic notification with Done and Snooze 30 min', async () => {
    const create = vi.fn(() => Promise.resolve('n1'));
    Object.assign(fakeBrowser.notifications, { create });
    await chromeNotifier.show(nudge);
    expect(create).toHaveBeenCalledWith('n1', {
      type: 'basic',
      iconUrl: expect.stringMatching(/\/icon\/128\.png$/) as string,
      title: 'Reminder',
      message: '14:00 weekdays: stretch.',
      buttons: [{ title: 'Done' }, { title: 'Snooze 30 min' }],
    });
  });

  it('opens dashboard routes', () => {
    expect(dashboardUrl('week')).toMatch(/dashboard\.html#\/week$/);
  });
});
