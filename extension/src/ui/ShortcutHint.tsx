/** Chrome shows command shortcuts with symbols on macOS. */
const MAC = /Mac/i.test(navigator.userAgent);

/** One quiet hint for the toggle-session shortcut, read out as words by screen readers. */
export function ShortcutHint({ mac = MAC }: { mac?: boolean }) {
  return (
    <span className="shortcut-hint">
      <span aria-hidden="true">{mac ? '⌥⇧R' : 'Alt+Shift+R'}</span>
      <span className="visually-hidden">{mac ? 'Option Shift R' : 'Alt Shift R'}</span>
    </span>
  );
}
