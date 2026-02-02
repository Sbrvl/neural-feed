import { useLayoutEffect, useRef, useState } from 'react';
import { DAYWEEK, WEEK, WEEK_DAYS, TOPICS, MODES, SCOPE_LABEL, modeColor } from '../data';
import { minutes, percent } from '../format';
import { Mark } from '../icons';
import { Segmented, Switch, Button, useToast } from '../ui';
import { WeekStrips, type Callout } from '../charts';
import { summarise } from '../data';
import { PageHeader } from './shared';

type Format = 'landscape' | 'portrait';
const SIZE: Record<Format, [number, number]> = { landscape: [1200, 630], portrait: [1080, 1350] };

export function ShareBoard() {
  const toast = useToast();
  const [format, setFormat] = useState<Format>('landscape');
  const [topics, setTopics] = useState(false);
  const [w, h] = SIZE[format];
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.5);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => e && setScale(e.contentRect.width / w));
    ro.observe(el);
    return () => ro.disconnect();
  }, [w]);
  return (
    <div className="page">
      <PageHeader
        eyebrow={`Week ${WEEK.number}`}
        title="Share the week"
        sub="A picture of your week, made on this device. Nothing is uploaded; you choose where it goes."
      />
      <div className="share-controls">
        <Segmented
          label="Image size"
          value={format}
          onChange={setFormat}
          options={[
            { value: 'landscape', label: '1200 × 630' },
            { value: 'portrait', label: '1080 × 1350' },
          ]}
        />
        <Switch label="Show topics" description="Off by default: topics can say more than you meant." checked={topics} onChange={setTopics} />
        <Button variant="primary" icon="download" onClick={() => toast({ text: `Saved neuralfeed-week-50-${w}x${h}.png` })}>
          Save PNG
        </Button>
      </div>
      <div ref={box} className={`share-preview share-preview-${format}`} style={{ aspectRatio: `${w} / ${h}` }}>
        <div className="share-scale" style={{ width: w, height: h, transform: `scale(${scale})` }}>
          <ShareCard format={format} showTopics={topics} />
        </div>
      </div>
    </div>
  );
}

/** The bare card at exact pixel size, for PNG export. */
export function ShareCardOnly({ format, showTopics }: { format: Format; showTopics: boolean }) {
  const [w, h] = SIZE[format];
  return (
    <div style={{ width: w, height: h }}>
      <ShareCard format={format} showTopics={showTopics} />
    </div>
  );
}

/** The poster's one annotation: the week's longest focus block. */
const LONGEST: Callout = (() => {
  let best = { day: 0, span: WEEK_DAYS[0]![0]! };
  WEEK_DAYS.forEach((spans, day) => summarise(spans).focus.forEach((s) => { if (s.end - s.start > best.span.end - best.span.start) best = { day, span: s }; }));
  const day = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][best.day];
  return { ...best, text: `Longest focus block, outlined: ${minutes(best.span.end - best.span.start)} on ${best.span.site}, ${day}` };
})();

function ShareCard({ format, showTopics }: { format: Format; showTopics: boolean }) {
  const total = DAYWEEK.attended;
  return (
    <article className={`sharecard sharecard-${format}`} aria-label="Share card">
      <header className="sharecard-head">
        <span className="sharecard-brand">
          <Mark size={28} />
          NeuralFeed
        </span>
        <span className="sharecard-week num">Week {WEEK.number} · {WEEK.label}, 2026</span>
      </header>
      <div className="sharecard-hero">
        <p className="sharecard-label">Active share · {SCOPE_LABEL.browser}</p>
        <p className="sharecard-figure">{percent(DAYWEEK.active)}</p>
        <p className="sharecard-sub">of {minutes(total)} on screen went to creating, deep reading and learning.</p>
      </div>
      <div className="sharecard-modes">
        <div className="sharecard-bar">
          {MODES.map((m) => (
            <span key={m.id} style={{ flexGrow: DAYWEEK.modes[m.id], background: modeColor(m.id) }} />
          ))}
        </div>
        <ul className="sharecard-legend">
          {MODES.map((m) => (
            <li key={m.id}>
              <span className="swatch" style={{ background: modeColor(m.id) }} />
              {m.label} <span className="num">{percent(DAYWEEK.modes[m.id] / total)}</span>
            </li>
          ))}
        </ul>
      </div>
      {format === 'portrait' && (
        <div className="sharecard-week-strips">
          <WeekStrips days={WEEK_DAYS} rowH={46} gap={14} interactive={false} callout={LONGEST} />
        </div>
      )}
      <dl className="sharecard-stats">
        <div>
          <dt>Focus blocks</dt>
          <dd className="num">{DAYWEEK.focusBlocks}</dd>
        </div>
        <div>
          <dt>Switches per hour</dt>
          <dd className="num">{DAYWEEK.switchesPerHour}</dd>
          <dd className="sharecard-gloss">Changes of activity of 30 s or more</dd>
        </div>
        <div>
          <dt>Chosen for you</dt>
          <dd className="num">{percent(WEEK.chosen)}</dd>
        </div>
        {showTopics && (
          <div className="sharecard-topics">
            <dt>Top topics</dt>
            <dd>{TOPICS.slice(0, 3).map((t) => t.name).join(', ')}</dd>
          </div>
        )}
      </dl>
      <footer className="sharecard-foot">Measured privately on my own device</footer>
    </article>
  );
}
