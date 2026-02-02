import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import * as ToggleGroup from '@radix-ui/react-toggle-group';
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

/** A choice of 2 to 4 values (Radix toggle group: arrow keys move). */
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
  return (
    <ToggleGroup.Root
      ref={list}
      type="single"
      className={`segmented segmented-${size}`}
      aria-label={label}
      value={value}
      onValueChange={(next) => {
        const picked = options.find((o) => o.value === next);
        if (picked) onChange(picked.value);
      }}
    >
      {indicator}
      {options.map((o) => (
        <ToggleGroup.Item key={o.value} value={o.value} className="segmented-option">
          <span className="segmented-text">{o.label}</span>
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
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
