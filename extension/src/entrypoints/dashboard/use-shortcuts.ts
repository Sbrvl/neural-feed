import { useEffect } from 'react';

export type ShortcutHandlers = Partial<Record<'j' | 'k' | '/' | '?' | 'Escape', () => void>>;

const typing = (target: EventTarget | null) =>
  target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;

/** Board: Linear (single-key shortcuts, ignored while typing except Esc). */
export function useShortcuts(handlers: ShortcutHandlers): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key !== 'Escape' && typing(event.target)) return;
      // An open dialog closes itself on Esc; preventing the default would keep it open.
      if (event.key === 'Escape' && document.querySelector('dialog[open]')) return;
      const handler = handlers[event.key as keyof ShortcutHandlers];
      if (!handler) return;
      event.preventDefault();
      handler();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
    };
  }, [handlers]);
}
