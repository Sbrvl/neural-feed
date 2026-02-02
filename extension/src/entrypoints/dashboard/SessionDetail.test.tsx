// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sampleHistory } from '../../demo/history';
import { ClipPanel } from './SessionDetail';

afterEach(cleanup);

const clips = sampleHistory(Date.UTC(2026, 11, 19, 12)).slice(0, 12);

describe('ClipPanel', () => {
  it('opens as a modal and moves focus to its heading', () => {
    render(<ClipPanel clips={clips} index={0} usual={clips} onClose={vi.fn()} onStep={vi.fn()} />);
    const panel = screen.getByRole('dialog', { name: /Clip 1/ });
    expect((panel as HTMLDialogElement).open).toBe(true);
    expect(document.activeElement?.id).toBe('clip-title');
  });

  it('closes through the dialog, which hands focus back to the page', async () => {
    const onClose = vi.fn();
    render(<ClipPanel clips={clips} index={0} usual={clips} onClose={onClose} onStep={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Close clip panel' }));
    expect(onClose).toHaveBeenCalled();
  });
});
