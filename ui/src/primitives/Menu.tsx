import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Icon } from '../icons';

export interface MenuItem {
  label: string;
  run: () => void;
  danger?: boolean;
}

/** A row's secondary actions behind one 44 px "More" button, for narrow layouts. */
export function Menu({ label, items }: { label: string; items: readonly MenuItem[] }) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger className="more-trigger" aria-label={label}>
        <Icon name="more" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="more-menu" align="end" sideOffset={4}>
          {items.map((it) => (
            <DropdownMenu.Item
              key={it.label}
              className={`more-item${it.danger ? ' is-danger' : ''}`}
              onSelect={it.run}
            >
              {it.label}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
