import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { Mode } from '@neuralfeed/core/domain';
import { DEFAULT_BEDTIME_MINUTE } from '@neuralfeed/core/rollup/clock';
import type { DaySpan } from '../modes';
import { expectAccessible } from '../test/axe';
import {
  afterRollover,
  BarList,
  DayColumns,
  DayStrip,
  fromRollover,
  GoalMeter,
  goalLabel,
  Heatmap,
  HourStrip,
  ModeBar,
  ModeRing,
  PlatformRow,
  ShareBar,
  Sparkline,
  StackedBar,
  WeekStrips,
} from '.';
import type { Range } from '.';

const min = 60_000;
const spans: DaySpan[] = [
  { start: 300, end: 360, mode: 'create', site: 'github.com' },
  { start: 370, end: 400, mode: 'scroll', site: 'x.com' },
  { start: 420, end: 450, mode: 'deep_read', site: 'aeon.co' },
];

const byMode = (values: Partial<Record<Mode, number>>): Record<Mode, number> => ({
  create: 0,
  deep_read: 0,
  learn: 0,
  scroll: 0,
  watch: 0,
  communicate: 0,
  other: 0,
  ...values,
});

describe('DayStrip', () => {
  it('is a roving-tabindex list with a tooltip per span', async () => {
    const { container } = render(<DayStrip spans={spans} now={600} label="Today by mode" />);
    const items = screen.getAllByRole('listitem');
    expect(items.map((i) => i.getAttribute('tabindex'))).toEqual(['-1', '-1', '0']);
    expect(items[0]?.getAttribute('aria-label')).toBe('Create · github.com · 09:00–10:00 · 1 h');
    items[2]?.focus();
    await userEvent.keyboard('{Home}');
    expect(document.activeElement).toBe(items[0]);
    expect(screen.getByRole('status').textContent).toContain('github.com');
    await userEvent.keyboard('{End}');
    expect(document.activeElement).toBe(items[2]);
    expect(container.querySelector('.daystrip-now-label')?.textContent).toBe('14:00');
    await expectAccessible(container);
  });

  it('selects a stretch with Shift and the arrows, and clears it with Escape', async () => {
    const seen: (Range | null)[] = [];
    function Scrub() {
      const [range, setRange] = useState<Range | null>(null);
      return (
        <DayStrip
          spans={spans}
          label="Today"
          range={range}
          onRange={(r) => {
            seen.push(r);
            setRange(r);
          }}
        />
      );
    }
    const { container } = render(<Scrub />);
    screen.getAllByRole('listitem')[0]?.focus();
    await userEvent.keyboard('{Shift>}{ArrowRight}{ArrowRight}{/Shift}');
    expect(seen.at(-1)).toEqual({ from: 300, to: 450 });
    expect(container.querySelector('.daystrip-range-box')).not.toBeNull();
    await userEvent.keyboard('{Escape}');
    expect(seen.at(-1)).toBeNull();
  });

  it('scrubs by dragging, in 5 minute steps, never past now', () => {
    const onRange = vi.fn();
    const { container } = render(
      <DayStrip spans={spans} label="Today" now={900} onRange={onRange} />,
    );
    const svg = container.querySelector('svg');
    if (!svg) throw new Error('no svg');
    // 640 px for 08:00 to 04:00 (240 to 1440): 1 px is 1.875 min.
    fireEvent.pointerDown(svg, { clientX: 64, pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 66 });
    expect(onRange).not.toHaveBeenCalled();
    fireEvent.pointerMove(svg, { clientX: 600 });
    expect(onRange).toHaveBeenLastCalledWith({ from: 360, to: 900 });
    fireEvent.pointerUp(svg);
    fireEvent.pointerMove(svg, { clientX: 200 });
    expect(onRange).toHaveBeenCalledTimes(1);
  });

  it('draws a typical day behind, bedtime and no now on a closed day', () => {
    const { container } = render(
      <DayStrip spans={spans} ghost={spans} label="Monday" bedtime={afterRollover(23 * 60)} />,
    );
    expect(container.querySelectorAll('.daystrip-ghost')).toHaveLength(3);
    expect(container.querySelector('.daystrip-bedtime')).not.toBeNull();
    expect(container.querySelector('.daystrip-now')).toBeNull();
  });
});

describe('WeekStrips', () => {
  const week = [[], spans, [{ start: 310, end: 340, mode: 'learn', site: 'mdn' }]] as DaySpan[][];

  it('moves between days with Up and Down, at the same time of day', async () => {
    const { container } = render(
      <WeekStrips
        days={week}
        notInstalled={1}
        highlight={1}
        callout={{ day: 1, span: spans[0] as DaySpan, text: 'Longest focus block, 1 h' }}
      />,
    );
    expect(screen.getByText('Not installed yet')).toBeDefined();
    const tue = within(screen.getByRole('list', { name: 'Tue' })).getAllByRole('listitem');
    expect(tue[0]?.getAttribute('tabindex')).toBe('0');
    tue[0]?.focus();
    await userEvent.keyboard('{ArrowDown}');
    const wed = within(screen.getByRole('list', { name: 'Wed' })).getAllByRole('listitem');
    expect(document.activeElement).toBe(wed[0]);
    expect(screen.getByRole('status').textContent).toMatch(/^Wed · Learn/);
    await userEvent.keyboard('{ArrowDown}{ArrowUp}');
    expect(document.activeElement?.getAttribute('aria-label')).toMatch(/^Tue · Create/);
    await userEvent.keyboard('{ArrowRight}');
    expect(document.activeElement?.getAttribute('aria-label')).toMatch(/^Tue · Scroll/);
    expect(container.querySelector('.weekstrips-callout text')?.textContent).toBe(
      'Longest focus block, 1 h',
    );
    await expectAccessible(container);
  });

  it('can be a quiet picture with no keyboard stops', () => {
    render(<WeekStrips days={week} interactive={false} />);
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
  });
});

describe('Bars', () => {
  it('ModeBar brackets the active share and labels every mode', async () => {
    const { container } = render(
      <ModeBar msByMode={byMode({ create: 30 * min, deep_read: 30 * min, scroll: 40 * min })} />,
    );
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe(
      'Time by mode: Create 30%, Deep read 30%, Learn 0%, Scroll 40%, Watch 0%, Communicate 0%, Other 0%',
    );
    expect(container.querySelector('.modebar-group')?.textContent).toBe('Active 60%');
    expect(container.querySelectorAll('.modebar-seg')).toHaveLength(3);
    expect(container.querySelector('.mode-legend-min')?.textContent).toBe('30 min');
    await expectAccessible(container);
  });

  it('ModeBar survives an empty day', () => {
    render(<ModeBar msByMode={byMode({})} size="sm" legend={false} />);
    expect(screen.getByRole('img').getAttribute('aria-label')).toContain('Create 0%');
  });

  it('ShareBar splits suggested, sponsored and chosen', async () => {
    const { container } = render(<ShareBar chosen={0.72} sponsored={0.08} unknown={0.1} />);
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe(
      '72% chosen for you, including 8% sponsored; 28% you chose',
    );
    expect(screen.getByText('Of the 90% we could label')).toBeDefined();
    await expectAccessible(container);
    render(<ShareBar chosen={0.5} size="sm" showLegend={false} />);
    expect(document.querySelectorAll('.seg-hatch')).toHaveLength(1);
  });

  it('StackedBar names each segment', async () => {
    const { container } = render(
      <StackedBar
        label="Topics"
        segments={[
          { key: 'tech', label: 'Tech and AI', share: 0.6, color: 'var(--topic-1)' },
          { key: 'other', label: 'Other', share: 0.4, color: 'var(--topic-other)' },
        ]}
      />,
    );
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe(
      'Topics: Tech and AI 60%, Other 40%',
    );
    await expectAccessible(container);
  });

  it('BarList is a table with last week as a tick and a delta column', async () => {
    const { container } = render(
      <BarList
        label="Sites"
        format={(v) => `${v} min`}
        rows={[
          { key: 'a', label: 'github.com', value: 100, previous: 80 },
          { key: 'b', label: 'x.com', value: 50 },
        ]}
        delta={(now, before) => `+${now - before}`}
      />,
    );
    expect(screen.getByRole('table', { name: 'Sites' })).toBeDefined();
    expect(screen.getByRole('rowheader', { name: 'github.com' })).toBeDefined();
    expect(container.querySelector('.barlist-prev')?.getAttribute('title')).toBe(
      'Last week: 80 min',
    );
    expect([...container.querySelectorAll('.barlist-delta')].map((c) => c.textContent)).toEqual([
      '+20',
      '',
    ]);
    await expectAccessible(container);
  });

  it('PlatformRow names each platform with its minutes', async () => {
    const { container } = render(
      <PlatformRow
        items={[
          ['youtube', 30 * min],
          ['linkedin', 19 * min],
        ]}
      />,
    );
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe(
      'YouTube 30 minutes, LinkedIn 19 minutes',
    );
    await expectAccessible(container);
  });

  it('GoalMeter marks a met goal and labels never use fractions', () => {
    const { container } = render(
      <>
        <GoalMeter current={0.47} target={0.4} unit="share" direction="over" />
        <GoalMeter current={93 * min} target={60 * min} unit="ms" warn={50 * min} />
        <GoalMeter current={0} target={0} unit="count" />
      </>,
    );
    const meters = [...container.querySelectorAll('.meter')].map((m) => m.className);
    expect(meters).toEqual([
      'meter meter-over is-met',
      'meter meter-under',
      'meter meter-under is-met',
    ]);
    expect(container.querySelector('.meter-warn')).not.toBeNull();
    expect(goalLabel({ current: 0.47, target: 0.4, unit: 'share' })).toBe('47% · goal 40%');
    expect(goalLabel({ current: 93 * min, target: 60 * min, unit: 'ms' })).toBe(
      '1 h 33 min · goal 1 h',
    );
    expect(goalLabel({ current: 2, target: 3, unit: 'count' })).toBe('2 · goal 3');
  });

  it('DayColumns highlights a day and draws zero as nothing', () => {
    const { container } = render(<DayColumns values={[0, 5, 10]} format={String} highlight={2} />);
    const bars = [...container.querySelectorAll<HTMLElement>('.days-bar')];
    expect(bars.map((b) => b.style.height)).toEqual(['0%', '50%', '100%']);
  });
});

describe('Time charts', () => {
  it('reorders local hours to start at 04:00', () => {
    const local = Array.from({ length: 24 }, (_, h) => h);
    expect(fromRollover(local).slice(0, 3)).toEqual([4, 5, 6]);
    expect(fromRollover(local).at(-1)).toBe(3);
    expect(afterRollover(23 * 60)).toBe(1140);
    expect(afterRollover(60)).toBe(1260);
    expect(afterRollover(DEFAULT_BEDTIME_MINUTE)).toBe(1140);
  });

  it('HourStrip labels the peak and the after-bedtime band', async () => {
    const values = Array.from({ length: 24 }, (_, i) =>
      i === 17 ? 48 * min : i % 3 ? 5 * min : 0,
    );
    const { container } = render(<HourStrip values={values} bedtimeIndex={22} />);
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe(
      'Feed time by hour. Most at 21:00, 48 minutes.',
    );
    expect(container.querySelector('.hours-peak')?.textContent).toBe('48');
    expect(container.querySelector('.hours-late-label tspan')).not.toBeNull();
    await expectAccessible(container);
  });

  it('HourStrip says when there is nothing yet', () => {
    const { container } = render(
      <HourStrip values={Array(24).fill(0) as number[]} bedtimeIndex={2} />,
    );
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe(
      'Feed time by hour. No time yet.',
    );
    expect(container.querySelector('.hours-peak')).toBeNull();
    expect(container.querySelector('.hours-late-label')?.textContent).toBe('After bedtime');
  });

  it('Heatmap is a table of days by hours', async () => {
    const rows = Array.from({ length: 7 }, (_, d) =>
      Array.from({ length: 24 }, (_, h) => (d === 2 && h === 20 ? 30 * min : 0)),
    );
    const { container } = render(<Heatmap rows={rows} bedtimeIndex={19} />);
    expect(screen.getAllByRole('row')).toHaveLength(8);
    expect(screen.getByRole('rowheader', { name: 'Wed' })).toBeDefined();
    expect(container.querySelectorAll('.heat-cell.is-zero')).toHaveLength(167);
    expect(container.querySelectorAll('.heat-cell.is-late')).toHaveLength(7 * 5);
    expect(container.querySelector('.heat-key')?.textContent).toContain('30 min in an hour');
    await expectAccessible(container);
  });

  it('Sparkline reads every point', async () => {
    const { container } = render(
      <Sparkline values={[0.4, 0.45, 0.5]} labels={['16 Nov', '23 Nov', '30 Nov']} />,
    );
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe(
      '16 Nov 40%, 23 Nov 45%, 30 Nov 50%',
    );
    expect(container.querySelectorAll('.trend-dot')).toHaveLength(2);
    await expectAccessible(container);
    render(<Sparkline values={[3]} labels={['7 Dec']} format={String} />);
  });

  it('ModeRing draws one arc per span and the now dot', () => {
    const { container } = render(<ModeRing spans={spans} now={600} size={22} />);
    expect(container.querySelectorAll('path')).toHaveLength(3);
    expect(container.querySelector('.modering-now')).not.toBeNull();
  });
});
