import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Icon } from '../icons';

export interface ToastInput {
  text: string;
  /** Such as Undo. Running it dismisses the toast. */
  action?: { label: string; run: () => void };
}
interface ToastItem extends ToastInput {
  id: number;
  leaving: boolean;
}

/** Toasts dismiss themselves after this long. */
export const TOAST_MS = 5_000;
/** The exit animation (--duration-fast); the toast is removed after it. */
const LEAVE_MS = 140;

const ToastContext = createContext<(toast: ToastInput) => void>(() => {
  throw new Error('useToast needs a ToastProvider above it');
});

/** Shows a toast: `useToast()({ text: 'Rule removed', action: { label: 'Undo', run } })`. */
export const useToast = () => useContext(ToastContext);

/** Toasts enter and leave with CSS animations (components.css); at most three show at once. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const next = useRef(0);
  const timers = useRef(new Set<number>());
  const later = useCallback((fn: () => void, ms: number) => {
    const timer = window.setTimeout(() => {
      timers.current.delete(timer);
      fn();
    }, ms);
    timers.current.add(timer);
  }, []);
  const dismiss = useCallback(
    (id: number) => {
      setItems((xs) => xs.map((x) => (x.id === id ? { ...x, leaving: true } : x)));
      later(() => {
        setItems((xs) => xs.filter((x) => x.id !== id));
      }, LEAVE_MS);
    },
    [later],
  );
  const show = useCallback(
    (toast: ToastInput) => {
      const id = ++next.current;
      setItems((xs) => [...xs.slice(-2), { ...toast, id, leaving: false }]);
      later(() => {
        dismiss(id);
      }, TOAST_MS);
    },
    [dismiss, later],
  );
  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const t of pending) window.clearTimeout(t);
    };
  }, []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="toast-region" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast${t.leaving ? ' is-leaving' : ''}`}>
            <Icon name="check" />
            <span>{t.text}</span>
            {t.action && (
              <button
                type="button"
                className="toast-action"
                onClick={() => {
                  t.action?.run();
                  dismiss(t.id);
                }}
              >
                {t.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
