import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { accessNeeded, originsFor, requestAccess } from './access';
import { focusListItem, rulesItem, setSwitch } from './store';

let granted: string[];

beforeEach(() => {
  fakeBrowser.reset();
  granted = [];
  Object.assign(fakeBrowser.permissions, {
    contains: vi.fn((p: { origins?: string[] }) =>
      Promise.resolve((p.origins ?? []).every((o) => granted.includes(o))),
    ),
    request: vi.fn((p: { origins?: string[] }) => {
      granted.push(...(p.origins ?? []));
      return Promise.resolve(true);
    }),
  });
});

describe('accessNeeded', () => {
  it('lists rule and focus-list domains and switch platforms the user has not granted', async () => {
    await rulesItem.setValue([
      { id: 'a', domain: 'reddit.com', kind: 'block', enabled: true, createdAt: 0 },
      { id: 'b', domain: 'news.com', kind: 'block', enabled: false, createdAt: 0 },
    ]);
    await focusListItem.setValue(['x.com']);
    await setSwitch('feature.instagram.reels', true);
    granted.push(...originsFor('x.com'));
    expect(await accessNeeded()).toEqual({ domains: ['reddit.com'], platforms: ['instagram'] });
    expect(await requestAccess(['reddit.com'])).toBe(true);
    expect(await accessNeeded()).toEqual({ domains: [], platforms: ['instagram'] });
  });

  it('needs nothing when nothing is set', async () => {
    expect(await accessNeeded()).toEqual({ domains: [], platforms: [] });
  });
});
