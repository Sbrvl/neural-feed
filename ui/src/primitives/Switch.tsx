import { useId, type ReactNode } from 'react';
import * as RadixSwitch from '@radix-ui/react-switch';

/** Radix switch: role="switch", Space and Enter toggle. */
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
