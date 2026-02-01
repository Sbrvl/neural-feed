import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { Mode } from '@neuralfeed/core/domain';
import { DEFAULT_BEDTIME_MINUTE } from '@neuralfeed/core/rollup/clock';
import { msByMode, type DaySpan } from '../modes';
import { expectAccessible } from '../test/axe';
import {
  BarList,
  DayColumns,
  DayStrip,
  DEFAULT_BEDTIME_MINUTE as UI_BEDTIME,
  feedDay,
  localInstant,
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
const hour = 60 * min;
const mon = feedDay('2026-12-14', 'UTC');
/** An instant on Monday at a local time; hours before 04:00 are the next morning. */
const at = (h: number, m = 0, day = mon) => day.start + ((h - 4 + 24) % 24) * hour + m * min;
const span = (from: number, to: number, mode: Mode, site: string): DaySpan => ({
  start: from,
  end: to,
  mode,
  site,
});
const spans: DaySpan[] = [
  span(at(9), at(10), 'create', 'github.com'),
  span(at(10, 10), at(10, 40), 'scroll', 'x.com'),
  span(at(11), at(11, 30), 'deep_read', 'aeon.co'),
];
const nextDay = (s: DaySpan, days: number): DaySpan => ({
  ...s,
  start: s.start + days * 24 * hour,
  end: s.end + days * 24 * hour,
});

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
    const { container } = render(
      <DayStrip day={mon} spans={spans} now={at(14)} label="Today by mode" />,
    );
    const items = screen.getAllByRole('listitem');
    expect(items.map((i) => i.getAttribute('tabindex'))).toEqual(['-1', '-1', '0']);
    expect(items[0]?.getAttribute('aria-label')).toBe('Create · github.com · 09:00–10:00 · 1 h');
    items[2]?.focus();
    await userEvent.keyboard('{Home}');
    expect(document.activeElement).toBe(items[0]);
    expect(container.querySelector('.chart-tip')?.textContent).toContain('github.com');
    // A keyboard focus ring sits above the dim layer, and the tooltip is not a live region.
    expect(container.querySelector('svg > .daystrip-focus')).not.toBeNull();
    expect(container.querySelector('.chart-tip')?.getAttribute('role')).toBeNull();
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
          day={mon}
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
    expect(seen.at(-1)).toEqual({ from: at(9), to: at(11, 30) });
    expect(screen.getByText(/^Selected/).textContent).toBe(
      'Selected 09:00 to 11:30: 2 h 30 min, mostly Create',
    );
    expect(screen.getByText(/^Selected/).getAttribute('aria-live')).toBe('polite');
    const hint = document.getElementById(
      screen.getAllByRole('listitem')[0]?.getAttribute('aria-describedby') ?? '',
    );
    expect(hint?.textContent).toMatch(/Shift.*arrow keys.*Escape/);
    expect(container.querySelector('.daystrip-range-box')).not.toBeNull();
    await userEvent.keyboard('{Escape}');
    expect(seen.at(-1)).toBeNull();
    expect(container.querySelector('[aria-live]')?.textContent).toBe('');
  });

  it('scrubs by dragging, in 5 minute steps, never past now', () => {
    const onRange = vi.fn();
    const { container } = render(
      <DayStrip day={mon} spans={spans} label="Today" now={at(19)} onRange={onRange} />,
    );
    const svg = container.querySelector('svg');
    if (!svg) throw new Error('no svg');
    // 640 px for 08:00 to 04:00 (20 h): 1 px is 1.875 min.
    fireEvent.pointerDown(svg, { clientX: 64, pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 66 });
    expect(onRange).not.toHaveBeenCalled();
    fireEvent.pointerMove(svg, { clientX: 600 });
    expect(onRange).toHaveBeenLastCalledWith({ from: at(10), to: at(19) });
    fireEvent.pointerUp(svg);
    fireEvent.pointerMove(svg, { clientX: 200 });
    expect(onRange).toHaveBeenCalledTimes(1);
  });

  it.each(['pointerCancel', 'lostPointerCapture'] as const)('ends a drag on %s', (end) => {
    const onRange = vi.fn();
    const { container } = render(
      <DayStrip day={mon} spans={spans} label="Today" now={at(19)} onRange={onRange} />,
    );
    const svg = container.querySelector('svg');
    if (!svg) throw new Error('no svg');
    fireEvent.pointerDown(svg, { clientX: 64, pointerId: 1 });
    fireEvent[end](svg, { pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 600 });
    expect(onRange).not.toHaveBeenCalled();
  });

  it('starts a new selection after a move without Shift', async () => {
    const onRange = vi.fn();
    render(<DayStrip day={mon} spans={spans} label="Today" onRange={onRange} />);
    screen.getAllByRole('listitem')[0]?.focus();
    await userEvent.keyboard('{Shift>}{ArrowRight}{/Shift}{ArrowRight}{Shift>}{ArrowLeft}{/Shift}');
    // Anchored on the third span, not the first.
    expect(onRange).toHaveBeenLastCalledWith({ from: at(10, 10), to: at(11, 30) });
  });

  it('keeps a selection to the visible window', async () => {
    const early = span(at(7), at(9), 'learn', 'mdn');
    const onRange = vi.fn();
    const { container } = render(
      <DayStrip
        day={mon}
        spans={[early, ...spans]}
        label="Today"
        range={{ from: at(6), to: at(10) }}
        onRange={onRange}
      />,
    );
    // Drawn from 08:00, the strip's left edge, not off it.
    expect(container.querySelector('.daystrip-dim')?.getAttribute('width')).toBe('0');
    screen.getAllByRole('listitem')[0]?.focus();
    await userEvent.keyboard('{Shift>}{ArrowRight}{/Shift}');
    expect(onRange).toHaveBeenLastCalledWith({ from: at(8), to: at(10) });
  });

  it('describes a hovered span by its tooltip', () => {
    const { container } = render(<DayStrip day={mon} spans={spans} label="Today" />);
    const item = screen.getAllByRole('listitem')[1];
    if (!item) throw new Error('no span');
    fireEvent.pointerEnter(item);
    const tip = container.querySelector('.chart-tip');
    expect(item.getAttribute('aria-describedby')).toBe(tip?.id);
    fireEvent.pointerLeave(item);
    expect(item.hasAttribute('aria-describedby')).toBe(false);
  });

  it('draws a typical day behind, bedtime and no now on a closed day', () => {
    const { container } = render(
      <DayStrip day={mon} spans={spans} ghost={spans} label="Monday" bedtimeMinute={23 * 60} />,
    );
    expect(container.querySelectorAll('.daystrip-ghost')).toHaveLength(3);
    expect(container.querySelector('.daystrip-bedtime')).not.toBeNull();
    expect(container.querySelector('.daystrip-now')).toBeNull();
  });

  it('skips spans that end before they start, and counts them as nothing', () => {
    const broken = span(at(12), at(11), 'scroll', 'x.com');
    render(<DayStrip day={mon} spans={[...spans, broken]} label="Today" />);
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(msByMode([broken]).scroll).toBe(0);
  });
});

describe('daylight saving days', () => {
  // Paris: clocks go forward at 02:00 on 29 March 2026 and back at 03:00 on 25 October 2026.
  const spring = feedDay('2026-03-28', 'Europe/Paris');
  const autumn = feedDay('2026-10-24', 'Europe/Paris');
  /** From 01:00 to 04:00 on the wall clock, across the change. */
  const late = (day: typeof spring): DaySpan => ({
    start: day.end - (day === spring ? 2 : 4) * hour,
    end: day.end,
    mode: 'scroll',
    site: 'x.com',
  });
  const widthOf = (day: typeof spring) => {
    const { container } = render(<DayStrip day={day} spans={[late(day)]} label="Day" />);
    const item = screen.getByRole('listitem');
    const width = Number(item.getAttribute('width'));
    const label = item.getAttribute('aria-label');
    container.remove();
    return { width, label };
  };

  it('is 23 hours in spring and 25 in autumn', () => {
    expect((spring.end - spring.start) / hour).toBe(23);
    expect((autumn.end - autumn.start) / hour).toBe(25);
    // 02:30 never happens on the spring night; 02:30 happens twice in autumn, the first is used.
    expect(localInstant(spring, 150)).toBeUndefined();
    expect(localInstant(autumn, 150)).toBe(Date.UTC(2026, 9, 25, 0, 30));
  });

  it('draws the spring day with its true durations', () => {
    // 08:00 to 04:00 is 19 h this night; 01:00 to 04:00 is 2 h of it.
    const { width, label } = widthOf(spring);
    expect(label).toBe('Scroll · x.com · 01:00–04:00 · 2 h');
    expect(width).toBeCloseTo((2 / 19) * 640 - 1, 5);
  });

  it('draws the autumn day with its true durations', () => {
    // 08:00 to 04:00 is 21 h this night; 01:00 to 04:00 is 4 h of it.
    const { width, label } = widthOf(autumn);
    expect(label).toBe('Scroll · x.com · 01:00–04:00 · 4 h');
    expect(width).toBeCloseTo((4 / 21) * 640 - 1, 5);
  });

  it('keeps one time scale across a week, so the short day ends early', () => {
    const days = [spring, feedDay('2026-03-29', 'Europe/Paris')].map((day) => ({
      day,
      spans: [],
    }));
    const { container } = render(<WeekStrips days={days} interactive={false} />);
    const tracks = [...container.querySelectorAll('.daystrip-track')].map((t) =>
      Number(t.getAttribute('width')),
    );
    expect(tracks[0]).toBeLessThan(tracks[1] ?? 0);
    expect((tracks[0] ?? 0) / (tracks[1] ?? 1)).toBeCloseTo(19 / 20, 5);
  });
});

describe('WeekStrips', () => {
  const week = [
    { day: mon, spans: [] },
    { day: feedDay('2026-12-15', 'UTC'), spans: spans.map((s) => nextDay(s, 1)) },
    {
      day: feedDay('2026-12-16', 'UTC'),
      spans: [nextDay(span(at(9, 10), at(9, 40), 'learn', 'mdn'), 2)],
    },
  ];

  it('moves between days with Up and Down, at the same time of day', async () => {
    const { container } = render(
      <WeekStrips
        days={week}
        notInstalled={1}
        highlight={1}
        callout={{
          day: 1,
          span: nextDay(spans[0] as DaySpan, 1),
          text: 'Longest focus block, 1 h',
        }}
      />,
    );
    expect(screen.getByText('Not installed yet')).toBeDefined();
    const tue = within(screen.getByRole('list', { name: 'Tue' })).getAllByRole('listitem');
    expect(tue[0]?.getAttribute('tabindex')).toBe('0');
    tue[0]?.focus();
    await userEvent.keyboard('{ArrowDown}');
    const wed = within(screen.getByRole('list', { name: 'Wed' })).getAllByRole('listitem');
    expect(document.activeElement).toBe(wed[0]);
    expect(container.querySelector('.chart-tip')?.textContent).toMatch(/^Wed · Learn/);
    await userEvent.keyboard('{ArrowDown}{ArrowUp}');
    expect(document.activeElement?.getAttribute('aria-label')).toMatch(/^Tue · Create/);
    await userEvent.keyboard('{ArrowRight}');
    expect(document.activeElement?.getAttribute('aria-label')).toMatch(/^Tue · Scroll/);
    expect(container.querySelector('.weekstrips-callout text')?.textContent).toBe(
      'Longest focus block, 1 h',
    );
    await expectAccessible(container);
  });

  it('is a quiet picture with a text summary when not interactive', async () => {
    const { container } = render(<WeekStrips days={week} interactive={false} notInstalled={1} />);
    expect(container.querySelector('[tabindex]')).toBeNull();
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(container.textContent).not.toMatch(/arrow keys/);
    const days = within(screen.getByRole('list', { name: 'Each day of the week by mode' }));
    expect(days.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Mon: not installed yet',
      'Tue: 2 h, mostly Create',
      'Wed: 30 min, mostly Learn',
    ]);
    await expectAccessible(container);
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

  it('DayColumns marks a day without data as a gap and says so', () => {
    const { container } = render(<DayColumns values={[null, 4]} format={String} />);
    expect(container.querySelector('.days-col.is-gap')).not.toBeNull();
    expect(container.querySelector('.days-plot')?.getAttribute('aria-label')).toBe(
      'Mon no data, Tue 4',
    );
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
    expect(UI_BEDTIME).toBe(DEFAULT_BEDTIME_MINUTE);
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

  it('HourStrip draws an empty day when there are no values at all', () => {
    const { container } = render(<HourStrip values={[]} bedtimeIndex={19} />);
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe(
      'Feed time by hour. No time yet.',
    );
    expect(container.querySelectorAll('.hours-bar')).toHaveLength(24);
    expect(container.querySelector('.hours-peak')).toBeNull();
    expect(container.innerHTML).not.toMatch(/NaN|Infinity/);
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
    const { container } = render(<ModeRing day={mon} spans={spans} now={at(14)} size={22} />);
    expect(container.querySelectorAll('path')).toHaveLength(3);
    expect(container.querySelector('.modering-now')).not.toBeNull();
  });
});
