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
  const descriptionId = `${id}-description`;
  // The description sits outside the label, so it may hold its own control (a time select).
  return (
    <div className={`switch-row${hideLabel ? ' switch-row-bare' : ''}`}>
      {!hideLabel && (
        <div className="switch-text">
          <label htmlFor={id} className="switch-label">
            {label}
          </label>
          {description && (
            <span id={descriptionId} className="switch-description">
              {description}
            </span>
          )}
        </div>
      )}
      <RadixSwitch.Root
        id={id}
        className="switch"
        checked={checked}
        onCheckedChange={onChange}
        disabled={disabled}
        aria-label={hideLabel ? label : undefined}
        aria-describedby={description && !hideLabel ? descriptionId : undefined}
      >
        <RadixSwitch.Thumb className="switch-thumb" />
      </RadixSwitch.Root>
    </div>
  );
}
