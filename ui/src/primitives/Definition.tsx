import { useId, type CSSProperties, type ReactNode } from 'react';
import { Icon } from '../icons';

/**
 * Every number's one-sentence definition, one tap away (D31). A native popover: the browser
 * handles open, light dismiss and Escape; CSS anchor positioning puts it under the trigger, and
 * browsers without it show it centred.
 */
export function Definition({ term, children }: { term: string; children: ReactNode }) {
  const question = (/s$/.test(term) ? 'What are ' : 'What is ') + term.toLowerCase() + '?';
  const id = useId();
  const anchor = { '--def-anchor': `--def${id.replace(/[^\w-]/g, '')}` } as CSSProperties;
  return (
    <span className="def" style={anchor}>
      <button type="button" className="def-trigger" aria-label={question} popoverTarget={id}>
        <Icon name="info" size={14} />
      </button>
      <span id={id} popover="auto" role="dialog" aria-label={term} className="def-popover">
        <span className="def-term">{term}</span>
        <span className="def-body">{children}</span>
      </span>
    </span>
  );
}
