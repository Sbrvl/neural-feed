import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getCurrentWindow, LogicalSize } from '@tauri-apps/api/window';
import { PLATFORMS } from '@neuralfeed/core/constants';
import type { DailyRollup } from '@neuralfeed/core/domain';
import { sumRollups } from '@neuralfeed/core/rollup/merge';
import {
  Button,
  Figure,
  Notice,
  Segmented,
  duration,
  isActiveMode,
  share,
  useData,
  type DataSource,
} from '@neuralfeed/ui';
import { DayStrip, feedDay, ModeRing } from '@neuralfeed/ui/charts';
import { CoverageTag } from '@neuralfeed/ui/dashboard';
import { api, errorMessage, type Status } from '../api';
import { ChromeStatus } from '../ChromeStatus';

/** Focus timer lengths, as on the extension's Limits page. */
const FOCUS_MINUTES = ['25', '50', '90'] as const;
type FocusMinutes = (typeof FOCUS_MINUTES)[number];
const PANEL_WIDTH = 360;

const sumMs = (rollups: readonly DailyRollup[], keep: (r: DailyRollup) => boolean) =>
  rollups.filter(keep).reduce((total, r) => total + r.attendedMs, 0);
const isFeed = (r: DailyRollup) => (PLATFORMS as readonly string[]).includes(r.scope);

/** "7 h 51" for the panel's one line: after the hours the minutes need no unit. */
const short = (ms: number) => duration(ms).replace(/(h \d+) min$/, '$1');
const clock = (at: number) =>
  new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

async function loadPanel(source: DataSource) {
  const [live, settings, status, view] = await Promise.all([
    source.getTodayLive(),
    source.getSettings(),
    api.status(),
    api.getSettings(),
  ]);
  return { live, settings, status, distractionApps: view.distractionApps };
}

/** Runs a command and shows its error in the panel. */
function useRun() {
  const [error, setError] = useState<string | null>(null);
  const run = (command: () => Promise<unknown>) => {
    setError(null);
    command().catch((caught: unknown) => {
      setError(errorMessage(caught));
    });
  };
  return { error, run };
}

/** The window fits the panel's height, which changes with the focus timer and notices. */
function useFitWindow() {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const fit = () => {
      void getCurrentWindow().setSize(new LogicalSize(PANEL_WIDTH, Math.ceil(node.offsetHeight)));
    };
    const observer = new ResizeObserver(fit);
    observer.observe(node);
    return () => {
      observer.disconnect();
    };
  }, []);
  return ref;
}

function FocusRow({ status, hidden }: { status: Status; hidden: readonly string[] }) {
  const [minutes, setMinutes] = useState<FocusMinutes>('50');
  const { error, run } = useRun();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = setInterval(() => {
      setNow(Date.now());
    }, 15_000);
    return () => {
      clearInterval(tick);
    };
  }, []);
  const until = status.focusUntil;
  return (
    <div className="menupanel-focus">
      {until !== null ? (
        <>
          <p className="menupanel-running">
            <strong className="num">
              {Math.max(1, Math.ceil((until - now) / 60_000))} min left
            </strong>
            <span>
              {hidden.length === 0
                ? 'No apps to hide'
                : `${String(hidden.length)} ${hidden.length === 1 ? 'app' : 'apps'} hidden`}
            </span>
          </p>
          <Button
            size="sm"
            variant="quiet"
            onClick={() => {
              run(api.stopFocus);
            }}
          >
            End now
          </Button>
        </>
      ) : (
        <>
          <Segmented
            size="sm"
            label="Focus length"
            value={minutes}
            onChange={setMinutes}
            options={FOCUS_MINUTES.map((m) => ({ value: m, label: `${m} min` }))}
          />
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              run(() => api.startFocus(Number(minutes)));
            }}
          >
            Start timer
          </Button>
        </>
      )}
      {error && (
        <p role="alert" className="menupanel-error">
          {error}
        </p>
      )}
    </div>
  );
}

/** The menu's shortcuts, as macOS menus have them. */
const SHORTCUTS: Readonly<Record<string, () => Promise<unknown>>> = {
  o: () => api.openWindow('today'),
  ',': api.openSettings,
  q: api.quit,
};

/** The menu bar panel: today on this Mac, the focus timer and the app's menu. */
export function Panel() {
  const state = useData('panel', loadPanel);
  const ref = useFitWindow();
  const { error, run } = useRun();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const command = e.metaKey ? SHORTCUTS[e.key] : undefined;
      if (!command) return;
      e.preventDefault();
      run(command);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  });
  if (state.status !== 'ready') {
    return (
      <div ref={ref} className="menupanel" role="dialog" aria-label="NeuralFeed today">
        {state.status === 'error' ? (
          <Notice tone="attention" title="Today could not be read">
            {state.error.message}
          </Notice>
        ) : (
          <p className="menupanel-sub">Loading today…</p>
        )}
      </div>
    );
  }
  const { live, settings, status, distractionApps } = state.data;
  const day = feedDay(live.day, settings.timeZone);
  const totals = sumRollups(live.rollups);
  const active = Object.entries(totals.msByMode)
    .filter(([mode]) => isActiveMode(mode as Parameters<typeof isActiveMode>[0]))
    .reduce((a, [, ms]) => a + ms, 0);
  const chrome = sumMs(live.rollups, (r) => r.scope !== 'desktop');
  const paused = status.pausedUntil !== null;
  const items = [
    {
      label: paused ? 'Resume recording' : 'Pause for 1 hour',
      meta:
        paused && status.pausedUntil !== null
          ? `Paused until ${clock(status.pausedUntil)}`
          : undefined,
      on: paused,
      act: () => {
        run(paused ? api.resume : () => api.pause(60));
      },
    },
    {
      label: 'Open NeuralFeed',
      key: '⌘O',
      act: () => {
        run(() => api.openWindow('today'));
      },
    },
    {
      label: 'Settings…',
      key: '⌘,',
      act: () => {
        run(api.openSettings);
      },
    },
    {
      label: 'Quit NeuralFeed',
      key: '⌘Q',
      act: () => {
        run(api.quit);
      },
    },
  ];
  return (
    <div ref={ref} className="menupanel" role="dialog" aria-label="NeuralFeed today">
      {status.notices.map((notice) => (
        <Notice key={notice} tone="attention" title={notice} />
      ))}
      {!status.recording && (
        <Notice tone="neutral" title="Recording apps is off">
          Turn it on in Settings, Tracking.
        </Notice>
      )}
      <div className="menupanel-hero">
        <ModeRing day={day} spans={live.spans} size={56} stroke={7} now={live.now} />
        <div>
          <p className="metric-label">
            Active today <CoverageTag coverage="mac" />
          </p>
          <Figure
            value={share(totals.attendedMs > 0 ? active / totals.attendedMs : 0)}
            size="title"
          />
          <p className="menupanel-sub">
            {duration(totals.attendedMs)} on screen · {totals.focusBlocks.length} focus{' '}
            {totals.focusBlocks.length === 1 ? 'block' : 'blocks'}
          </p>
        </div>
      </div>
      <DayStrip
        day={day}
        spans={live.spans}
        now={live.now}
        height={22}
        axis={false}
        label="Today by mode"
        bedtimeMinute={settings.bedtimeMinute}
      />
      {/* Feeds are part of Chrome's time, so they sit inside it rather than beside it. */}
      <p className="menupanel-split num">
        <span>
          Chrome {short(chrome)}{' '}
          <span className="menupanel-feeds">(feeds {short(sumMs(live.rollups, isFeed))})</span>
        </span>
        <span aria-hidden="true">·</span>
        <span>Apps {short(sumMs(live.rollups, (r) => r.scope === 'desktop'))}</span>
      </p>
      <ChromeStatus seenAt={status.extensionSeenAt} now={live.now} />
      <FocusRow status={status} hidden={distractionApps} />
      <ul className="menupanel-menu" role="menu" aria-label="NeuralFeed">
        {items.map((item) => (
          <li
            key={item.label}
            role="menuitem"
            tabIndex={0}
            className={item.on ? 'is-on' : undefined}
            onClick={item.act}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                item.act();
              }
            }}
          >
            <span>{item.label}</span>
            {item.meta && <span className="menupanel-meta">{item.meta}</span>}
            {item.key && <kbd>{item.key}</kbd>}
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="menupanel-error">
          {error}
        </p>
      )}
    </div>
  );
}
