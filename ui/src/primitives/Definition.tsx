import type { ReactNode } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Icon } from '../icons';

/** Every number's one-sentence definition, one tap away (D31). */
export function Definition({ term, children }: { term: string; children: ReactNode }) {
  const question = (/s$/.test(term) ? 'What are ' : 'What is ') + term.toLowerCase() + '?';
  return (
    <Popover.Root>
      <Popover.Trigger className="def-trigger" aria-label={question}>
        <Icon name="info" size={14} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="def-popover"
          side="bottom"
          align="start"
          sideOffset={6}
          collisionPadding={16}
        >
          <p className="def-term">{term}</p>
          <p className="def-body">{children}</p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
