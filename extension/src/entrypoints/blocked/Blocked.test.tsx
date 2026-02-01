// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { dayKey } from '@neuralfeed/core/time';
import { nonceItem, overrideCountsItem } from '../../focus/store';
import { Blocked, PAUSE_SECONDS, type BlockedActions } from './Blocked';

function stubMotion(reduced: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reduced && query.includes('reduce'),
  }));
}

function actions(overrides: Partial<BlockedActions> = {}): BlockedActions {
  return {
    openForFiveMinutes: vi.fn(() => Promise.resolve()),
    closeTab: vi.fn(() => Promise.resolve()),
    ...overrides,
  };
}

const openButton = () => screen.getByRole('button', { name: 'Open for 5 minutes' });

async function waitOutPause() {
  for (let i = 0; i < PAUSE_SECONDS; i++)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
}

beforeEach(async () => {
  fakeBrowser.reset();
  await nonceItem.setValue('n1');
  stubMotion(false);
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Blocked', () => {
  it.each([
    ['?d=reddit.com&r=schedule&u=12%3A00', 'reddit.com is blocked until 12:00.'],
    ['?d=youtube.com&r=limit&m=20', 'You set a 20-minute daily limit for youtube.com.'],
    ['?d=reddit.com&r=block', 'You blocked reddit.com.'],
    ['?f=feature.instagram.reels', 'Reels are off. Your messages and posts still work.'],
  ])('names the rule for %s', (search, text) => {
    render(<Blocked search={search} actions={actions()} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(text);
  });

  it('links the parts of the site a feature block leaves open', () => {
    render(<Blocked search="?f=feature.linkedin.feed" actions={actions()} />);
    const nav = screen.getByRole('navigation', { name: 'Still open:' });
    expect(nav.querySelector('a[href="https://www.linkedin.com/messaging/"]')?.textContent).toBe(
      'Messages',
    );
  });

  it('names the end of a focus session', () => {
    const until = new Date(2026, 11, 21, 10, 25).getTime();
    render(<Blocked search={`?d=x.com&r=focus&u=${until}`} actions={actions()} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(
      /^x\.com is blocked until 10:25.*focus session ends\.$/,
    );
  });

  it('enables the override after the pause and opens the site through it', async () => {
    const act$ = actions();
    render(<Blocked search="?d=reddit.com&r=block&n=n1" actions={act$} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(openButton()).toHaveProperty('disabled', true);
    expect(screen.getByText('Available in 5 s')).toBeTruthy();
    expect(document.querySelector('.blocked-pause')).not.toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(screen.getByText('Available in 4 s')).toBeTruthy();
    await waitOutPause();
    expect(openButton()).toHaveProperty('disabled', false);
    expect(document.querySelector('.blocked-pause')).toBeNull();
    fireEvent.click(openButton());
    expect(act$.openForFiveMinutes).toHaveBeenCalledWith({
      type: 'site',
      domain: 'reddit.com',
      reason: { kind: 'block' },
    });
  });

  it('keeps the pause but shows no moving bar with reduced motion', async () => {
    stubMotion(true);
    render(<Blocked search="?d=reddit.com&r=block&n=n1" actions={actions()} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(document.querySelector('.blocked-pause')).toBeNull();
    expect(openButton()).toHaveProperty('disabled', true);
  });

  it('offers only Close tab when the query names nothing', () => {
    const act$ = actions();
    render(<Blocked search="?d=https%3A%2F%2Freddit.com%2Fr%2Fall" actions={act$} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('This page is paused.');
    expect(screen.queryByRole('button', { name: 'Open for 5 minutes' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close tab' }));
    expect(act$.closeTab).toHaveBeenCalledOnce();
  });

  it('offers no override on a page the extension did not open', async () => {
    render(<Blocked search="?d=reddit.com&r=block&n=forged" actions={actions()} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6_000);
    });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('You blocked reddit.com.');
    expect(screen.queryByRole('button', { name: 'Open for 5 minutes' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Close tab' })).toBeTruthy();
  });

  it('renders nothing inside a frame', () => {
    vi.spyOn(window, 'top', 'get').mockReturnValue({} as Window);
    const { container } = render(
      <Blocked search="?d=reddit.com&r=block&n=n1" actions={actions()} />,
    );
    expect(container.innerHTML).toBe('');
  });

  it("shows today's override count", async () => {
    const today = dayKey(Date.now(), Intl.DateTimeFormat().resolvedOptions().timeZone);
    await overrideCountsItem.setValue({ [today]: 2 });
    render(<Blocked search="?d=reddit.com&r=block&n=n1" actions={actions()} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText('Opened 2 times today.')).toBeTruthy();
  });

  it('says so when the override fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const act$ = actions({ openForFiveMinutes: () => Promise.reject(new Error('no rule')) });
    render(<Blocked search="?d=reddit.com&r=block&n=n1" actions={act$} />);
    await waitOutPause();
    await act(async () => {
      fireEvent.click(openButton());
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByRole('alert').textContent).toContain('The page did not open. Try again.');
    expect(openButton()).toHaveProperty('disabled', false);
    expect(error).toHaveBeenCalled();
  });
});
