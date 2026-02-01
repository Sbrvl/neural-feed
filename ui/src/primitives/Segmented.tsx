import { useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import * as RadixTabs from '@radix-ui/react-tabs';

export interface Option<T extends string> {
  value: T;
  label: string;
}

/**
 * One indicator per control that slides to the selected option with the spring token
 * (components.css), in CSS rather than a layout-animation library (spec §18: prefer CSS).
 */
function useIndicator(list: RefObject<HTMLElement | null>, value: string) {
  const [box, setBox] = useState<{ x: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const selected = list.current?.querySelector<HTMLElement>(
      '[data-state="on"], [data-state="active"]',
    );
    if (!selected) return;
    const measure = () => {
      setBox({ x: selected.offsetLeft, width: selected.offsetWidth });
    };
    measure();
    // Webfonts can change an option's width after the first paint.
    const ro = new ResizeObserver(measure);
    ro.observe(selected);
    return () => {
      ro.disconnect();
    };
  }, [list, value]);
  return box && box.width > 0 ? (
    <span
      className="segmented-indicator"
      style={{ width: box.width, transform: `translateX(${box.x}px)` }}
      aria-hidden="true"
    />
  ) : null;
}

/**
 * A choice of 2 to 4 values: native radios in a radiogroup, so the browser gives arrow keys and
 * form semantics without a library.
 */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  size = 'md',
}: {
  options: readonly Option<T>[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  size?: 'sm' | 'md';
}) {
  const list = useRef<HTMLDivElement>(null);
  const indicator = useIndicator(list, value);
  const name = useId();
  return (
    <div ref={list} role="radiogroup" aria-label={label} className={`segmented segmented-${size}`}>
      {indicator}
      {options.map((o) => (
        <label
          key={o.value}
          className="segmented-option"
          data-state={o.value === value ? 'on' : 'off'}
        >
          <input
            type="radio"
            className="segmented-input"
            name={name}
            value={o.value}
            checked={o.value === value}
            onChange={() => {
              onChange(o.value);
            }}
          />
          <span className="segmented-text">{o.label}</span>
        </label>
      ))}
    </div>
  );
}

/**
 * Tabs that switch a panel in place, drawn as the segmented control (Radix tabs: tablist
 * semantics, arrow keys move). The selected panel is the only one rendered.
 */
export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
  size = 'md',
  children,
}: {
  tabs: readonly Option<T>[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  size?: 'sm' | 'md';
  children: ReactNode;
}) {
  const list = useRef<HTMLDivElement>(null);
  const indicator = useIndicator(list, value);
  return (
    <RadixTabs.Root
      value={value}
      onValueChange={(next) => {
        const picked = tabs.find((t) => t.value === next);
        if (picked) onChange(picked.value);
      }}
    >
      <RadixTabs.List ref={list} className={`segmented segmented-${size}`} aria-label={label}>
        {indicator}
        {tabs.map((t) => (
          <RadixTabs.Trigger key={t.value} value={t.value} className="segmented-option">
            <span className="segmented-text">{t.label}</span>
          </RadixTabs.Trigger>
        ))}
      </RadixTabs.List>
      <RadixTabs.Content value={value}>{children}</RadixTabs.Content>
    </RadixTabs.Root>
  );
}
