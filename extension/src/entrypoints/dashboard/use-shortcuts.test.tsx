// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useShortcuts } from './use-shortcuts';
import type { ShortcutHandlers } from './use-shortcuts';

afterEach(cleanup);

function Harness({ handlers, dialogOpen }: { handlers: ShortcutHandlers; dialogOpen: boolean }) {
  useShortcuts(handlers);
  return <dialog open={dialogOpen} />;
}

function press(key: string): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  document.body.dispatchEvent(event);
  return event;
}

describe('useShortcuts', () => {
  it('runs single-key shortcuts', () => {
    const j = vi.fn();
    render(<Harness handlers={{ j }} dialogOpen={false} />);
    expect(press('j').defaultPrevented).toBe(true);
    expect(j).toHaveBeenCalled();
  });

  it('leaves Esc to an open dialog so it can close', () => {
    const escape = vi.fn();
    render(<Harness handlers={{ Escape: escape }} dialogOpen />);
    expect(press('Escape').defaultPrevented).toBe(false);
    expect(escape).not.toHaveBeenCalled();
  });
});
