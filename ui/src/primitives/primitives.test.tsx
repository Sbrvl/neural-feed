import { act, render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { expectAccessible } from '../test/axe';
import { Badge, PermissionBadge } from './Badge';
import { Button, IconButton, LinkButton } from './Button';
import { Card, LockedTile, Tile } from './Card';
import { Definition } from './Definition';
import { Dialog } from './Dialog';
import { DeltaTag, Figure } from './Figure';
import { Menu } from './Menu';
import { Segmented, Tabs } from './Segmented';
import { EmptyState, Kbd, Notice, Skeleton } from './States';
import { Switch } from './Switch';
import { TOAST_MS, ToastProvider, useToast } from './Toast';
import { Tooltip, TooltipProvider } from './Tooltip';

describe('Button', () => {
  it('renders variants with icons and stays a plain button', async () => {
    const onClick = vi.fn();
    const { container } = render(
      <>
        <Button variant="primary" icon="download" onClick={onClick}>
          Export
        </Button>
        <LinkButton href="#/week" iconAfter="arrowRight">
          Open this week
        </LinkButton>
        <IconButton icon="close" label="Close" />
      </>,
    );
    const button = screen.getByRole('button', { name: 'Export' });
    expect(button).toHaveProperty('type', 'button');
    expect(button.className).toBe('btn btn-primary btn-md');
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
    expect(screen.getByRole('link', { name: 'Open this week' }).className).toBe(
      'btn btn-secondary btn-md',
    );
    expect(screen.getByRole('button', { name: 'Close' })).toBeDefined();
    await expectAccessible(container);
  });
});

describe('Switch', () => {
  function Controlled() {
    const [on, setOn] = useState(false);
    return (
      <Switch checked={on} onChange={setOn} label="Nudges" description="At most one an hour" />
    );
  }

  it('toggles from its label and the keyboard', async () => {
    const { container } = render(<Controlled />);
    const sw = screen.getByRole('switch', { name: /Nudges/ });
    expect(sw.getAttribute('aria-checked')).toBe('false');
    await userEvent.click(screen.getByText('Nudges'));
    expect(sw.getAttribute('aria-checked')).toBe('true');
    sw.focus();
    await userEvent.keyboard(' ');
    expect(sw.getAttribute('aria-checked')).toBe('false');
    await expectAccessible(container);
  });

  it('describes the switch with a description that may hold its own control', async () => {
    const onChange = vi.fn();
    render(
      <Switch
        checked={false}
        onChange={onChange}
        label="Evening wrap-up"
        description={
          <>
            At <input aria-label="Time" defaultValue="21:00" />
          </>
        }
      />,
    );
    const sw = screen.getByRole('switch', { name: 'Evening wrap-up' });
    expect(sw.getAttribute('aria-describedby')).toBe(
      screen.getByRole('textbox', { name: 'Time' }).parentElement?.id,
    );
    await userEvent.click(screen.getByRole('textbox', { name: 'Time' }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('keeps an accessible name when the label is hidden', () => {
    render(<Switch checked onChange={vi.fn()} label="YouTube" hideLabel disabled />);
    const sw = screen.getByRole('switch', { name: 'YouTube' });
    expect(sw).toHaveProperty('disabled', true);
  });
});

describe('Segmented and Tabs', () => {
  const options = [
    { value: 'week', label: 'This week' },
    { value: 'last', label: 'Last week' },
  ] as const;

  it('picks a value and ignores deselection', async () => {
    const onChange = vi.fn();
    const { container } = render(
      <Segmented options={options} value="week" onChange={onChange} label="Week" />,
    );
    await userEvent.click(screen.getByRole('radio', { name: 'Last week' }));
    expect(onChange).toHaveBeenCalledWith('last');
    onChange.mockClear();
    await userEvent.click(screen.getByRole('radio', { name: 'This week' }));
    expect(onChange).not.toHaveBeenCalled();
    await expectAccessible(container);
  });

  it('switches tab panels with the arrow keys', async () => {
    function Controlled() {
      const [tab, setTab] = useState<'week' | 'last'>('week');
      return (
        <Tabs tabs={options} value={tab} onChange={setTab} label="Week">
          <p>Panel {tab}</p>
        </Tabs>
      );
    }
    const { container } = render(<Controlled />);
    expect(screen.getByRole('tabpanel').textContent).toBe('Panel week');
    screen.getByRole('tab', { name: 'This week' }).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Last week' }).getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(screen.getByRole('tabpanel').textContent).toBe('Panel last');
    await expectAccessible(container);
  });
});

describe('Figure and DeltaTag', () => {
  it('sets units smaller and speaks the full figure', async () => {
    const { container } = render(<Figure value="6 h 52 min" label="6 hours 52 minutes" />);
    expect([...container.querySelectorAll('.figure-num')].map((n) => n.textContent)).toEqual([
      '6',
      '52',
    ]);
    expect(screen.getByRole('img', { name: '6 hours 52 minutes' })).toBeDefined();
    render(<Figure value="61%" />);
    expect(container.ownerDocument.querySelector('.figure-pct')?.textContent).toBe('%');
    await expectAccessible(container);
  });

  it('draws up and down alike and says it in words', () => {
    render(
      <DeltaTag
        delta={{ direction: 'up', amount: '7 pts', spoken: '7 percentage points higher' }}
      />,
    );
    expect(screen.getByText('7 percentage points higher').className).toBe('visually-hidden');
    expect(document.querySelector('.delta-glyph')).not.toBeNull();
  });

  it('says when comparisons start in the first week', () => {
    render(<DeltaTag delta={null} />);
    expect(screen.getByText('Compared from Monday')).toBeDefined();
  });

  it('draws no glyph for no change', () => {
    render(<DeltaTag delta={{ direction: 'flat', amount: 'same', spoken: 'Same' }} />);
    expect(document.querySelector('.delta-glyph')).toBeNull();
  });
});

describe('Definition', () => {
  it('opens a one-sentence definition', async () => {
    const { container } = render(
      <Definition term="Focus blocks">Stretches of 25 minutes.</Definition>,
    );
    const trigger = screen.getByRole('button', { name: 'What are focus blocks?' });
    // jsdom keeps a popover hidden and can't open it; the browser does (e2e).
    const popover = screen.getByRole('dialog', { hidden: true });
    expect(popover.getAttribute('aria-label')).toBe('Focus blocks');
    expect(trigger.getAttribute('popovertarget')).toBe(popover.id);
    expect(popover.getAttribute('popover')).toBe('auto');
    expect(popover.textContent).toContain('Stretches of 25 minutes.');
    await expectAccessible(container);
  });

  it('asks "what is" for a singular term', () => {
    render(<Definition term="Active share">Share of time.</Definition>);
    expect(screen.getByRole('button', { name: 'What is active share?' })).toBeDefined();
  });
});

describe('Tooltip', () => {
  it('shows on focus without taking the trigger name', async () => {
    const { container } = render(
      <TooltipProvider delayDuration={0}>
        <Tooltip content="Open for 5 minutes">
          <button type="button">Override</button>
        </Tooltip>
      </TooltipProvider>,
    );
    await userEvent.tab();
    expect((await screen.findByRole('tooltip')).textContent).toBe('Open for 5 minutes');
    expect(screen.getByRole('button', { name: 'Override' })).toBeDefined();
    await expectAccessible(container);
  });
});

describe('Menu', () => {
  it('runs the chosen item', async () => {
    const edit = vi.fn();
    const remove = vi.fn();
    const { container } = render(
      <Menu
        label="More for youtube.com"
        items={[
          { label: 'Edit', run: edit },
          { label: 'Remove', run: remove, danger: true },
        ]}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'More for youtube.com' }));
    const menu = screen.getByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: 'Remove' }).className).toContain('is-danger');
    await userEvent.click(within(menu).getByRole('menuitem', { name: 'Edit' }));
    expect(edit).toHaveBeenCalledOnce();
    expect(remove).not.toHaveBeenCalled();
    await expectAccessible(container);
  });
});

describe('Dialog', () => {
  it('closes on Escape', async () => {
    const onClose = vi.fn();
    render(
      <Dialog
        open
        onClose={onClose}
        title="Delete everything?"
        description="This removes every day NeuralFeed has stored."
        actions={<Button variant="danger">Delete</Button>}
      >
        <p>It cannot be undone.</p>
      </Dialog>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Delete everything?' });
    expect(dialog.getAttribute('aria-describedby')).not.toBeNull();
    await expectAccessible(document.body);
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('renders nothing when closed', () => {
    render(<Dialog open={false} onClose={vi.fn()} title="Hidden" actions={null} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('Toast', () => {
  function Trigger({ onUndo }: { onUndo: () => void }) {
    const toast = useToast();
    return (
      <Button
        onClick={() => {
          toast({ text: 'Rule removed', action: { label: 'Undo', run: onUndo } });
        }}
      >
        Remove
      </Button>
    );
  }

  it('runs its action and dismisses', async () => {
    const onUndo = vi.fn();
    const { container } = render(
      <ToastProvider>
        <Trigger onUndo={onUndo} />
      </ToastProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(screen.getByRole('status').textContent).toContain('Rule removed');
    await expectAccessible(container);
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onUndo).toHaveBeenCalledOnce();
  });

  it('dismisses itself and keeps at most three', () => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <Trigger onUndo={vi.fn()} />
      </ToastProvider>,
    );
    const button = screen.getByRole('button', { name: 'Remove' });
    act(() => {
      for (let i = 0; i < 4; i++) button.click();
    });
    expect(screen.getAllByText('Rule removed')).toHaveLength(3);
    act(() => {
      vi.advanceTimersByTime(TOAST_MS);
    });
    expect(screen.getByRole('status').querySelectorAll('.toast.is-leaving')).toHaveLength(3);
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(screen.queryByText('Rule removed')).toBeNull();
    vi.useRealTimers();
  });

  it('fails loudly without a provider', () => {
    const { result } = renderHook(() => useToast());
    expect(() => {
      result.current({ text: 'Lost' });
    }).toThrow('ToastProvider');
  });
});

describe('Card and Tile', () => {
  it('renders a tile with its definition, delta and week columns', async () => {
    const { container } = render(
      <div className="tiles">
        <Tile
          label="Switches per hour"
          definition="Changes between modes per hour on screen."
          value="14"
          delta={{ direction: 'down', amount: '2', spoken: '2 fewer than the week before' }}
          days={[10, 12, 0, 14, 9, 8, 11]}
          format={String}
          highlight={3}
          note="Fewest from 10:05 to 11:48"
          tag="Feeds"
        />
        <Tile label="Focus blocks" definition="Long stretches." value="3" href="#/week/focus" />
        <LockedTile label="Chosen for you" day={5} note="Arrives with the first feed insight." />
      </div>,
    );
    expect(screen.getByText('hour').closest('.nowrap')).not.toBeNull();
    expect(screen.getByRole('link', { name: 'Focus blocks' }).getAttribute('href')).toBe(
      '#/week/focus',
    );
    expect(screen.getByRole('img', { name: /Thu 14/ })).toBeDefined();
    expect(container.querySelector('.days-col.is-highlight')).not.toBeNull();
    expect(screen.getByText('Day 5')).toBeDefined();
    await expectAccessible(container);
  });

  it('renders a card with a title', async () => {
    const { container } = render(
      <Card title="Day by hour" variant="flush" className="extra">
        <p>Body</p>
      </Card>,
    );
    expect(container.firstElementChild?.className).toBe('panel panel-flush extra');
    expect(screen.getByRole('heading', { name: 'Day by hour' })).toBeDefined();
    await expectAccessible(container);
  });
});

describe('Badges and states', () => {
  it('names permission states in words', async () => {
    const { container } = render(
      <>
        <PermissionBadge state="on" />
        <PermissionBadge state="needs-permission" />
        <PermissionBadge state="pending" />
        <Badge tone="off">Off</Badge>
      </>,
    );
    expect(screen.getByText('Needs permission').className).toBe('badge badge-attention');
    expect(screen.getByText('Asking Chrome').className).toBe('badge badge-pending');
    await expectAccessible(container);
  });

  it('announces attention notices only', async () => {
    const { container } = render(
      <>
        <Notice title="Paused for 1 hour">Tracking resumes at 15:00.</Notice>
        <Notice tone="attention" title="Could not read your data" action={<Button>Retry</Button>} />
        <EmptyState title="Nothing yet" action={<Button>Choose platforms</Button>}>
          Scroll as usual.
        </EmptyState>
        <Skeleton width="60%" />
        <Kbd>Esc</Kbd>
      </>,
    );
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'Nothing yet' })).toBeDefined();
    await expectAccessible(container);
  });
});
