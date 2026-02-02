// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IDLE } from '../../session';
import type { SessionState } from '../../session';
import { PopupView } from './PopupView';
import type { PopupViewProps } from './PopupView';

afterEach(cleanup);

function renderPopup(overrides: Partial<PopupViewProps> = {}) {
  const props: PopupViewProps = {
    state: IDLE,
    mode: 'demo',
    reading: {
      relative: { state: 'ready', relative: 0.18 },
      sentence: 'A sentence.',
      context: 'TikTok · Fri 18 Dec',
    },
    failed: false,
    now: 0,
    busy: false,
    onToggle: vi.fn(),
    onFix: vi.fn(),
    onOpenDashboard: vi.fn(),
    onOpenOptions: vi.fn(),
    onRetry: vi.fn(),
    ...overrides,
  };
  render(<PopupView {...props} />);
  return props;
}

const recording: SessionState = {
  status: 'recording',
  sessionId: 's',
  tabId: 1,
  platform: 'tiktok',
  startedAt: 0,
  clipId: 'c',
  streamId: 'x',
  clipCount: 3,
  error: null,
};

describe('PopupView', () => {
  it('shows one number against your usual, the sentence and the caveat', () => {
    renderPopup();
    expect(screen.getByText('+18%')).toBeTruthy();
    expect(screen.getByText('vs your usual')).toBeTruthy();
    expect(screen.getByText('A sentence.')).toBeTruthy();
    expect(screen.getByText('Model estimate, not a measurement.')).toBeTruthy();
    expect(screen.getByText('Demo')).toBeTruthy();
    expect(screen.getByText('Last session · TikTok · Fri 18 Dec')).toBeTruthy();
  });

  it('shows one shortcut hint, read out as words', () => {
    renderPopup();
    const toggle = screen.getByRole('button', { name: /Start session/ });
    expect(toggle.textContent).toMatch(/Alt Shift R|Option Shift R/);
    expect(toggle.querySelectorAll('kbd')).toHaveLength(0);
  });

  it('offers a retry instead of an endless placeholder when results cannot be read', async () => {
    const props = renderPopup({ reading: null, failed: true });
    expect(screen.getByRole('alert').textContent).toContain('could not be read');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(props.onRetry).toHaveBeenCalled();
  });

  it('shows calibration progress instead of a number', () => {
    renderPopup({
      reading: {
        relative: { state: 'calibrating', clips: 4, needed: 10 },
        sentence: 'Watch 6 more clips.',
        context: null,
      },
    });
    expect(screen.getByText('4/10')).toBeTruthy();
    expect(screen.queryByText(/%/)).toBeNull();
  });

  it('disables the toggle while a start or stop is on its way', () => {
    renderPopup({ busy: true });
    expect(screen.getByRole('button', { name: /Start session/ })).toHaveProperty('disabled', true);
  });

  it('shows a loading placeholder until results arrive', () => {
    renderPopup({ reading: null });
    expect(screen.queryByText('vs your usual')).toBeNull();
    expect(screen.getByText('Model estimate, not a measurement.')).toBeTruthy();
  });

  it('shows the recording strip with timer and clip count, and a stop button', async () => {
    const props = renderPopup({ state: recording, now: 125_000 });
    expect(screen.getByRole('status').textContent).toContain('2:05');
    expect(screen.getByText('3 clips')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: /Stop session/ }));
    expect(props.onToggle).toHaveBeenCalled();
  });

  it('shows an error with the one action that fixes it', async () => {
    const props = renderPopup({
      state: {
        ...IDLE,
        error: { message: 'Your server rejected the API key.', fix: 'openOptions' },
      },
    });
    expect(screen.getByRole('alert').textContent).toContain('rejected the API key');
    await userEvent.click(screen.getByRole('button', { name: 'Open options' }));
    expect(props.onFix).toHaveBeenCalledWith('openOptions');
  });

  it('offers no action when there is nothing to fix', () => {
    renderPopup({ state: { ...IDLE, error: { message: 'Too long.', fix: 'none' } } });
    expect(screen.getByRole('alert').querySelector('button')).toBeNull();
  });
});
