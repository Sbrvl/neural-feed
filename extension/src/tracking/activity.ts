/** Keystrokes in editable fields within this window... */
export const TYPING_WINDOW_MS = 30_000;
/** ...at least this many make the mode `create` (D33). */
export const TYPING_MIN_KEYSTROKES = 20;

const TEXT_INPUT_TYPES = new Set(['', 'text', 'search', 'email', 'url', 'tel']);
/** Autocomplete tokens of secret fields, whatever their type says. */
const SECRET_AUTOCOMPLETE = /\b(?:current-password|new-password|one-time-code|cc-number|cc-csc)\b/;
/** UI that password managers inject into pages (1Password, Bitwarden, LastPass, Dashlane, Proton Pass). */
const PASSWORD_MANAGER_UI = [
  'com-1password-button',
  'com-1password-menu',
  '[data-1p-ignore]',
  '[id^="bitwarden"]',
  '[class*="bitwarden"]',
  '[data-lastpass-root]',
  '[data-lastpass-icon-root]',
  '[data-dashlanecreated]',
  '[data-protonpass-root]',
].join(',');

// Not scroll: pages scroll themselves (carousels, smooth scrolling); wheel, touch and keys cover the user.
const INPUT_EVENTS = ['pointerdown', 'pointermove', 'wheel', 'touchstart'] as const;

/**
 * True for a field whose keystrokes count as writing. Password fields, secret autocomplete
 * fields and password manager UI never count.
 */
export function isWritingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element) || target.closest(PASSWORD_MANAGER_UI) !== null) return false;
  if (target instanceof HTMLInputElement)
    return (
      TEXT_INPUT_TYPES.has(target.getAttribute('type')?.toLowerCase() ?? '') &&
      !SECRET_AUTOCOMPLETE.test(target.autocomplete)
    );
  if (target instanceof HTMLTextAreaElement) return !SECRET_AUTOCOMPLETE.test(target.autocomplete);
  return target.closest('[contenteditable]:not([contenteditable="false"])') !== null;
}

/** A watched video covers at least this share of the viewport. */
export const WATCHED_VIDEO_SHARE = 0.25;

/**
 * A video the user is plausibly watching: playing with sound, not a decorative loop, and
 * covering WATCHED_VIDEO_SHARE of the viewport. Muted autoplay previews never count.
 */
export function watchedVideoInView(
  doc: Document,
  viewportWidth: number,
  viewportHeight: number,
): boolean {
  return Array.from(doc.querySelectorAll('video')).some((video) => {
    if (video.paused || video.ended || video.muted || video.volume === 0 || video.loop)
      return false;
    const rect = video.getBoundingClientRect();
    const width = Math.min(rect.right, viewportWidth) - Math.max(rect.left, 0);
    const height = Math.min(rect.bottom, viewportHeight) - Math.max(rect.top, 0);
    return (
      width > 0 &&
      height > 0 &&
      width * height >= WATCHED_VIDEO_SHARE * viewportWidth * viewportHeight
    );
  });
}

export interface ActivityMonitor {
  /** Monotonic time of the last input of any kind, or -Infinity before the first. */
  readonly lastInputAt: number;
  /** True with at least TYPING_MIN_KEYSTROKES keystrokes in the TYPING_WINDOW_MS before `now`. */
  typing(now: number): boolean;
  /** Keystrokes counted since the last call. */
  takeKeystrokes(): number;
  dispose(): void;
}

/**
 * Watches input on a document. Keystrokes are counted, never read: the handler never touches
 * the event's key, code or the field's value (D34).
 */
export function createActivityMonitor(doc: Document, elapsed: () => number): ActivityMonitor {
  let lastInputAt = Number.NEGATIVE_INFINITY;
  let untaken = 0;
  const recent: number[] = [];

  const onInput = () => {
    lastInputAt = elapsed();
  };
  const count = (event: Event) => {
    const path = event.composedPath();
    // closest() stops at shadow roots; the composed path also holds the hosts above them.
    if (path.some((node) => node instanceof Element && node.matches(PASSWORD_MANAGER_UI))) return;
    if (!isWritingTarget(path[0] ?? event.target)) return;
    recent.push(lastInputAt);
    untaken++;
  };
  const onKeyDown = (event: KeyboardEvent) => {
    lastInputAt = elapsed();
    // An IME sends a keydown per candidate key; its composition counts once, when it ends.
    if (!event.repeat && !event.isComposing) count(event);
  };
  const onCompositionEnd = (event: CompositionEvent) => {
    lastInputAt = elapsed();
    count(event);
  };

  const options = { capture: true, passive: true };
  for (const type of INPUT_EVENTS) doc.addEventListener(type, onInput, options);
  doc.addEventListener('keydown', onKeyDown, options);
  doc.addEventListener('compositionend', onCompositionEnd, options);

  return {
    get lastInputAt() {
      return lastInputAt;
    },
    typing(at) {
      while (recent.length > 0 && (recent[0] ?? at) <= at - TYPING_WINDOW_MS) recent.shift();
      return recent.length >= TYPING_MIN_KEYSTROKES;
    },
    takeKeystrokes() {
      const count = untaken;
      untaken = 0;
      return count;
    },
    dispose() {
      for (const type of INPUT_EVENTS) doc.removeEventListener(type, onInput, options);
      doc.removeEventListener('keydown', onKeyDown, options);
      doc.removeEventListener('compositionend', onCompositionEnd, options);
    },
  };
}
