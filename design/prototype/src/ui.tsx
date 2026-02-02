import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode, type ButtonHTMLAttributes } from 'react';
import * as RadixSwitch from '@radix-ui/react-switch';
import * as ToggleGroup from '@radix-ui/react-toggle-group';
import * as Popover from '@radix-ui/react-popover';
import * as RadixDialog from '@radix-ui/react-dialog';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Icon, type IconName } from './icons';
import { PlatformMark } from './logos';
import type { Delta } from './format';
import type { PlatformId, PermissionState } from './data';

/* ---------- Buttons ---------- */

type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'danger';

export function Button({
  variant = 'secondary',
  size = 'md',
  icon,
  iconAfter,
  className = '',
  children,
  ...rest
}: {
  variant?: ButtonVariant;
  size?: 'sm' | 'md';
  icon?: IconName;
  iconAfter?: IconName;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className={`btn btn-${variant} btn-${size} ${className}`} {...rest}>
      {icon && <Icon name={icon} />}
      {children}
      {iconAfter && <Icon name={iconAfter} />}
    </button>
  );
}

export function LinkButton({
  href,
  variant = 'secondary',
  size = 'md',
  icon,
  iconAfter,
  children,
  className = '',
}: {
  href: string;
  variant?: ButtonVariant;
  size?: 'sm' | 'md';
  icon?: IconName;
  iconAfter?: IconName;
  children: ReactNode;
  className?: string;
}) {
  return (
    <a href={href} className={`btn btn-${variant} btn-${size} ${className}`}>
      {icon && <Icon name={icon} />}
      {children}
      {iconAfter && <Icon name={iconAfter} />}
    </a>
  );
}

export function IconButton({
  icon,
  label,
  ...rest
}: { icon: IconName; label: string } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className="icon-btn" aria-label={label} title={label} {...rest}>
      <Icon name={icon} />
    </button>
  );
}

/* ---------- Switch (Radix: role="switch", Space and Enter) ---------- */

export function Switch({
  checked,
  onChange,
  label,
  description,
  disabled,
  hideLabel,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: ReactNode;
  disabled?: boolean;
  hideLabel?: boolean;
}) {
  const id = useId();
  return (
    <div className={`switch-row${hideLabel ? ' switch-row-bare' : ''}`}>
      {!hideLabel && (
        <label htmlFor={id} className="switch-text">
          <span className="switch-label">{label}</span>
          {description && <span className="switch-description">{description}</span>}
        </label>
      )}
      <RadixSwitch.Root
        id={id}
        className="switch"
        checked={checked}
        onCheckedChange={onChange}
        disabled={disabled}
        aria-label={hideLabel ? label : undefined}
      >
        <RadixSwitch.Thumb className="switch-thumb" />
      </RadixSwitch.Root>
    </div>
  );
}

/* ---------- Segmented control (Radix toggle group, arrow keys move; Motion slides the indicator) ---------- */

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  size = 'md',
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  size?: 'sm' | 'md';
}) {
  const group = useId();
  const reduce = useReducedMotion();
  return (
    <ToggleGroup.Root
      type="single"
      className={`segmented segmented-${size}`}
      aria-label={label}
      value={value}
      onValueChange={(v) => {
        if (v) onChange(v as T);
      }}
    >
      {options.map((o) => (
        <ToggleGroup.Item key={o.value} value={o.value} className="segmented-option">
          {o.value === value && (
            <motion.span
              layoutId={group}
              className="segmented-indicator"
              transition={reduce ? { duration: 0 } : { type: 'spring', stiffness: 520, damping: 42 }}
              aria-hidden="true"
            />
          )}
          <span className="segmented-text">{o.label}</span>
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}

/* ---------- Figures and deltas ---------- */

/** A number that eases to its new value over 200 ms; instant under reduced motion. */
export function useTween(value: number, ms = 200): number {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    if (reduce) {
      setShown(value);
      from.current = value;
      return;
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / ms);
      const e = 1 - (1 - k) ** 3;
      const v = a + (value - a) * e;
      setShown(v);
      from.current = v;
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, ms, reduce]);
  return shown;
}

/** A figure with its unit set smaller, e.g. 6 h 52 min. */
export function Figure({ value, size = 'figure', label }: { value: string; size?: 'display' | 'figure' | 'title' | 'popup'; label?: string }) {
  const parts = value.split(/(\d+(?:\.\d+)?)/).filter(Boolean);
  return (
    <span className={`figure figure-${size}`} aria-label={label}>
      {parts.map((p, i) =>
        /^\d/.test(p) ? (
          <span key={i} className="figure-num">
            {p}
          </span>
        ) : (
          <span key={i} className={p.trim() === '%' ? 'figure-pct' : 'figure-unit'}>
            {p.trim()}
          </span>
        ),
      )}
    </span>
  );
}

/** Up and down drawn the same way, in the same colour. Direction is information, not a verdict. */
export function DeltaTag({ delta, context = 'vs the week before' }: { delta: Delta | null; context?: string }) {
  if (!delta) {
    return <span className="delta delta-pending">Comparisons start Monday</span>;
  }
  return (
    <span className="delta" title={delta.spoken}>
      <span className="visually-hidden">{delta.spoken}</span>
      <span aria-hidden="true" className="delta-visual">
        {delta.direction !== 'flat' && <DeltaGlyph direction={delta.direction} />}
        <span className="delta-amount">{delta.amount}</span>
        <span className="delta-context">{context}</span>
      </span>
    </span>
  );
}

export function DeltaGlyph({ direction }: { direction: 'up' | 'down' }) {
  return (
    <svg className="delta-glyph" width="8" height="8" viewBox="0 0 8 8" aria-hidden="true">
      {direction === 'up' ? <path d="M4 1 7.5 6.5h-7z" /> : <path d="M4 7 .5 1.5h7z" />}
    </svg>
  );
}

/* ---------- Definition: every number's definition is one tap away ---------- */

export function Definition({ term, children }: { term: string; children: ReactNode }) {
  return (
    <Popover.Root>
      <Popover.Trigger className="def-trigger" aria-label={(/s$/.test(term) ? 'What are ' : 'What is ') + term.toLowerCase() + '?'}>
        <Icon name="info" size={14} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="def-popover" side="bottom" align="start" sideOffset={6} collisionPadding={16}>
          <p className="def-term">{term}</p>
          <p className="def-body">{children}</p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/* ---------- Platform marks ---------- */

/** Colour plus name, never colour alone. No third-party logos. */
export function PlatformDot({ id, size = 8 }: { id: PlatformId; size?: number }) {
  return <span className="platform-dot" style={{ background: `var(--platform-${id})`, width: size, height: size }} aria-hidden="true" />;
}

export function PlatformName({ id, name, tone = 'brand' }: { id: PlatformId; name: string; tone?: 'mono' | 'brand' }) {
  return (
    <span className="platform-name">
      <PlatformMark id={id} tone={tone} />
      {name}
    </span>
  );
}

export function PermissionBadge({ state }: { state: PermissionState }) {
  const map = {
    on: { text: 'On', cls: 'badge-on' },
    off: { text: 'Off', cls: 'badge-off' },
    'needs-permission': { text: 'Needs permission', cls: 'badge-attention' },
  } as const;
  const m = map[state];
  return <span className={`badge ${m.cls}`}>{m.text}</span>;
}

/* ---------- Dialog (Radix: focus trap, Escape, restores focus) ---------- */

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  actions,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children?: ReactNode;
  actions: ReactNode;
}) {
  return (
    <RadixDialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="dialog-overlay" />
        <RadixDialog.Content className="dialog">
          <RadixDialog.Title className="dialog-title">{title}</RadixDialog.Title>
          {description && <RadixDialog.Description className="dialog-description">{description}</RadixDialog.Description>}
          {children && <div className="dialog-content">{children}</div>}
          <div className="dialog-actions">{actions}</div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

/* ---------- Toast ---------- */

interface ToastItem {
  id: number;
  text: string;
  action?: { label: string; run: () => void };
}
const ToastContext = createContext<(t: Omit<ToastItem, 'id'>) => void>(() => undefined);
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const show = useCallback((t: Omit<ToastItem, 'id'>) => {
    const id = Date.now() + Math.random();
    setItems((xs) => [...xs.slice(-2), { ...t, id }]);
    window.setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), 5000);
  }, []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="toast-region" role="status" aria-live="polite">
        <AnimatePresence initial={false}>
          {items.map((t) => (
            <motion.div
              key={t.id}
              className="toast"
              layout
              initial={{ opacity: 0, y: 12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, transition: { duration: 0.14 } }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            >
              <Icon name="check" />
              <span>{t.text}</span>
              {t.action && (
                <button
                  type="button"
                  className="toast-action"
                  onClick={() => {
                    t.action?.run();
                    setItems((xs) => xs.filter((x) => x.id !== t.id));
                  }}
                >
                  {t.action.label}
                </button>
              )}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

/* ---------- States ---------- */

export function EmptyState({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <EmptyArt />
      <h2 className="empty-title">{title}</h2>
      <p className="empty-body">{children}</p>
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}

/** Seven empty day columns on a hairline: the shape of a week waiting for data. */
function EmptyArt() {
  return (
    <svg className="empty-art" width="120" height="48" viewBox="0 0 120 48" aria-hidden="true">
      {Array.from({ length: 7 }, (_, i) => (
        <rect key={i} x={4 + i * 16.5} y={12 + ((i * 7) % 3) * 6} width="12" height={34 - 12 - ((i * 7) % 3) * 6} rx="2" className="empty-art-col" />
      ))}
      <path d="M0 46.5h120" className="empty-art-axis" />
    </svg>
  );
}

export function Skeleton({ width, height = 16, radius }: { width: number | string; height?: number; radius?: number }) {
  return <span className="skeleton" style={{ width, height, borderRadius: radius }} aria-hidden="true" />;
}

export function Notice({ tone = 'neutral', title, children, action }: { tone?: 'neutral' | 'attention'; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className={`notice notice-${tone}`} role={tone === 'attention' ? 'alert' : undefined}>
      <Icon name={tone === 'attention' ? 'warning' : 'info'} />
      <div className="notice-text">
        <p className="notice-title">{title}</p>
        {children && <p className="notice-body">{children}</p>}
      </div>
      {action && <div className="notice-action">{action}</div>}
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

/** A row's secondary actions behind one 44 px "More" button, for narrow layouts. */
export function MoreMenu({ label, items }: { label: string; items: { label: string; run: () => void; danger?: boolean }[] }) {
  return (
    <Popover.Root>
      <Popover.Trigger className="more-trigger" aria-label={label}>
        <Icon name="more" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="more-menu" align="end" sideOffset={4}>
          {items.map((it) => (
            <Popover.Close key={it.label} className={`more-item${it.danger ? ' is-danger' : ''}`} onClick={it.run}>
              {it.label}
            </Popover.Close>
          ))}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
