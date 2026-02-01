import { useState } from 'react';
import { MODES, TODAY_SPANS, TODAY_NOW, TOPICS, PLATFORMS, GOALS, NOTIFICATIONS, DAYWEEK, WEEK, WEEK_DAYS, SITES, summarise, modeColor } from '../data';
import { minutes, minutesDelta, percent, shareDelta } from '../format';
import { Button, IconButton, Switch, Segmented, DeltaTag, Figure, Definition, EmptyState, Skeleton, Notice, Dialog, useToast, PermissionBadge, PlatformName, Kbd } from '../ui';
import { DayStrip, ModeBar, ShareBar, StackedBar, HourStrip, GoalMeter, Trend, ModeRing } from '../charts';
import { SiteIcon, PlatformMark } from '../logos';
import { MacNotification, ReminderCard } from './Notifications';
import { HOURS, BEDTIME_INDEX } from '../data';
import { Tile, DEFINITIONS } from './shared';
import { SpanRow } from './Today';

/** Component inventory: every component, every state, on one board. */
export function SystemBoard() {
  const toast = useToast();
  const [sw, setSw] = useState(true);
  const [seg, setSeg] = useState('week');
  const [dialog, setDialog] = useState(false);
  return (
    <div className="board system">
      <div className="board-head">
        <p className="eyebrow">docs/design/system.md</p>
        <h1 className="board-title">Components</h1>
      </div>

      <Spec title="Colour">
        <div className="swatches">
          {['bg', 'surface', 'surface-sunken', 'border', 'border-strong', 'text', 'text-2', 'text-3', 'accent', 'accent-tint', 'data-ink', 'data-paper'].map((t) => (
            <div key={t} className="swatch-card">
              <span className="swatch-chip" style={{ background: `var(--${t})` }} />
              <span className="clock">--{t}</span>
            </div>
          ))}
        </div>
        <div className="swatches">
          {MODES.map((m) => (
            <div key={m.id} className="swatch-card">
              <span className="swatch-chip" style={{ background: modeColor(m.id) }} />
              <span className="clock">--mode-{m.id}</span>
            </div>
          ))}
        </div>
        <div className="swatches">
          {TOPICS.map((t) => (
            <div key={t.name} className="swatch-card">
              <span className="swatch-chip" style={{ background: `var(${t.token})` }} />
              <span className="clock">{t.token}</span>
            </div>
          ))}
          {PLATFORMS.map((p) => (
            <div key={p.id} className="swatch-card">
              <span className="swatch-chip" style={{ background: `var(--platform-${p.id})` }} />
              <span className="clock">--platform-{p.id}</span>
            </div>
          ))}
        </div>
      </Spec>

      <Spec title="Type">
        <div className="type-specimen">
          <p className="t-display">{percent(DAYWEEK.active)}</p>
          <p className="t-title-1">A more active week</p>
          <p className="t-figure">{minutes(SITES[0]!.minutes)}</p>
          <p className="t-title-2">Day by day</p>
          <p className="t-title-3">{percent(WEEK.chosen)} was suggested or promoted</p>
          <p className="t-body">Text on the page is read in memory on your device, matched to a topic, and dropped.</p>
          <p className="t-small">Shares of classified time. 14% couldn’t be classified.</p>
          <p className="t-label">Focus blocks</p>
          <p className="t-num">09:48–11:40 · 1 h 52 min</p>
        </div>
      </Spec>

      <Spec title="Number tile with delta">
        <div className="tiles tiles-4">
          <Tile label="Focus blocks" def={DEFINITIONS.focus} value={String(DAYWEEK.focusBlocks)} delta={{ direction: 'up', amount: `${DAYWEEK.focusBlocks - DAYWEEK.lastFocusBlocks} blocks`, spoken: `${DAYWEEK.focusBlocks - DAYWEEK.lastFocusBlocks} blocks more than the week before` }} days={WEEK_DAYS.map((d) => summarise(d).focusBlocks)} format={(v) => String(v)} />
          <Tile label="After bedtime" def={DEFINITIONS.bedtime} value={minutes(WEEK.afterBedtime)} delta={minutesDelta(WEEK.afterBedtime, WEEK.lastWeekAfterBedtime)} />
          <Tile label="Chosen for you" tag="Feeds" def={DEFINITIONS.chosen} value={percent(WEEK.chosen)} delta={shareDelta(WEEK.chosen, WEEK.lastWeekChosen)} />
          <Tile label="Active share" def={DEFINITIONS.active} value={percent(DAYWEEK.active)} delta={null} />
        </div>
      </Spec>

      <Spec title="Readout row and deltas">
        <div className="spec-row">
          <div className="hero-figure">
            <p className="metric-label">
              <span>Active share</span>
              <Definition term="Active share">{DEFINITIONS.active}</Definition>
            </p>
            <Figure value="47%" size="display" />
            <DeltaTag delta={shareDelta(0.47, 0.41)} />
          </div>
          <div className="spec-stack">
            <DeltaTag delta={minutesDelta(412, 451)} />
            <DeltaTag delta={shareDelta(0.71, 0.64)} />
            <DeltaTag delta={minutesDelta(60, 60)} />
            <DeltaTag delta={null} />
          </div>
          <div className="spec-grow">
            <Trend values={[0.38, 0.42, 0.4, 0.36, 0.44, 0.39, 0.41, 0.47]} labels={['1', '2', '3', '4', '5', '6', '7', '8']} />
          </div>
        </div>
      </Spec>

      <Spec title="Day strip, mode bar, share bar, stacked bar, hours">
        <DayStrip spans={TODAY_SPANS} now={TODAY_NOW} height={40} label="Day strip" />
        <ModeBar minutesByMode={{ create: 178, 'deep-read': 63, learn: 48, scroll: 79, watch: 38, communicate: 30, other: 35 }} />
        <ShareBar chosen={0.71} sponsored={0.08} unknown={0.06} />
        <StackedBar segments={TOPICS.map((t) => ({ key: t.name, label: t.name, share: t.share, color: `var(${t.token})` }))} label="Topics" />
        <HourStrip minutes={HOURS} bedtimeIndex={BEDTIME_INDEX} />
      </Spec>

      <Spec title="Session list row">
        <ol className="spans">
          {TODAY_SPANS.slice(2, 5).map((s, i) => (
            <SpanRow key={i} span={s} />
          ))}
        </ol>
      </Spec>

      <Spec title="Goal progress">
        <ul className="popup-goals spec-goals">
          {GOALS.map((g) => (
            <li key={g.id}>
              <span className="popup-goal-label">{g.label}</span>
              <GoalMeter current={g.current} target={g.target} unit={g.unit} direction={g.direction} />
              <span className="popup-goal-num num">
                {g.current}/{g.target}
              </span>
            </li>
          ))}
        </ul>
      </Spec>

      <Spec title="Controls">
        <div className="spec-row spec-wrap">
          <Button variant="primary">Primary</Button>
          <Button>Secondary</Button>
          <Button variant="quiet">Quiet</Button>
          <Button variant="danger" icon="trash">
            Delete
          </Button>
          <Button disabled>Disabled</Button>
          <Button size="sm" icon="plus">
            Small
          </Button>
          <IconButton icon="chevronLeft" label="Previous" />
          <Kbd>1</Kbd>
        </div>
        <div className="spec-row spec-wrap">
          <Segmented label="Example" value={seg} onChange={setSeg} options={[{ value: 'today', label: 'Today' }, { value: 'week', label: 'Week' }, { value: 'sites', label: 'Sites' }]} />
          <Switch label="Ask during a long scroll" checked={sw} onChange={setSw} />
          <Switch label="Disabled" checked={false} onChange={() => undefined} disabled />
        </div>
        <div className="spec-row spec-wrap">
          <PermissionBadge state="on" />
          <PermissionBadge state="off" />
          <PermissionBadge state="needs-permission" />
          <span className="badge badge-pending">
            <span className="spinner" aria-hidden="true" /> Asking Chrome
          </span>
          <PlatformName id="linkedin" name="LinkedIn" />
          <span className="chip">Check something</span>
          <span className="metric-tag">Feeds</span>
        </div>
      </Spec>

      <Spec title="Feedback">
        <div className="spec-row spec-wrap">
          <Button onClick={() => toast({ text: 'Goal set', action: { label: 'Undo', run: () => undefined } })}>Show toast</Button>
          <Button onClick={() => setDialog(true)}>Open dialog</Button>
        </div>
        <Notice title="Handles are kept for 30 days">They’re deleted with the rest of the raw events.</Notice>
        <Notice tone="attention" title="This week couldn’t be read" action={<Button icon="refresh">Try again</Button>}>
          Nothing was lost, and tracking continues.
        </Notice>
        <div className="spec-row">
          <Skeleton width={120} height={14} />
          <Skeleton width={80} height={32} />
          <Skeleton width={200} height={20} />
        </div>
        <EmptyState title="Nothing yet this week">Your first readout appears after 10 minutes on screen.</EmptyState>
        </Spec>

      <Spec title="Logos">
        <div className="spec-row">
          {(['youtube', 'tiktok', 'instagram', 'linkedin', 'x', 'reddit'] as const).map((id) => (
            <PlatformMark key={id} id={id} tone="brand" />
          ))}
          {(['youtube', 'tiktok', 'instagram', 'linkedin', 'x', 'reddit'] as const).map((id) => (
            <PlatformMark key={'m' + id} id={id} tone="mono" />
          ))}
        </div>
        <div className="spec-row">
          {([20, 24, 32] as const).map((s) => (
            <SiteIcon key={s} domain="github.com" size={s} />
          ))}
          {([20, 24, 32] as const).map((s) => (
            <SiteIcon key={'l' + s} domain="stratechery.com" size={s} />
          ))}
        </div>
      </Spec>

      <Spec title="Ring and goal meter">
        <div className="spec-row">
          <ModeRing spans={TODAY_SPANS} size={22} stroke={3.5} now={TODAY_NOW} />
          <ModeRing spans={TODAY_SPANS} size={48} stroke={6} now={TODAY_NOW} />
          <div style={{ width: 240 }}>
            <GoalMeter current={47} target={40} unit="%" direction="over" />
          </div>
          <div style={{ width: 240 }}>
            <GoalMeter current={12} target={30} unit="min" direction="under" />
          </div>
        </div>
      </Spec>

      <Spec title="Notifications and reminders">
        <div className="spec-row">
          <MacNotification title={NOTIFICATIONS.evening.title} body={NOTIFICATIONS.evening.body} time="21:00" />
          <ReminderCard text="Is this still what you wanted?" when="after 20 min scrolling" />
        </div>
      </Spec>

      <Dialog
        open={dialog}
        onClose={() => setDialog(false)}
        title="Stop tracking github.com?"
        description="Nothing on this site will be recorded from now on, and its time is deleted."
        actions={
          <>
            <Button variant="quiet" onClick={() => setDialog(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => setDialog(false)}>
              Exclude
            </Button>
          </>
        }
      />
    </div>
  );
}

function Spec({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="spec" aria-label={title}>
      <h2 className="spec-title">{title}</h2>
      <div className="spec-body">{children}</div>
    </section>
  );
}
