import { useEffect, useRef, useState } from 'react';
import { TOPIC_IDS, TOPICS } from '@neuralfeed/core/taxonomy';
import { feedDay } from '../charts/daytime';
import { useData } from '../data';
import { share } from '../format';
import { Button } from '../primitives/Button';
import { Segmented } from '../primitives/Segmented';
import { Switch } from '../primitives/Switch';
import { useToast } from '../primitives/Toast';
import { COVERAGE_LABEL } from '../dashboard/copy';
import { feedRollups, isoWeek, metrics, rangeLabel, totals, weekDays } from '../dashboard/model';
import { PageHeader } from '../dashboard/parts';
import { useRoute } from '../dashboard/router';
import { Loaded } from '../dashboard/states';
import { CARD_SIZE, drawCard, readInk, type CardData, type CardFormat } from './share-card';
import { loadWeek, type WeekData } from './week-data';

export default function ShareScreen() {
  const param = useRoute().query.get('w');
  const state = useData(`week:${param ?? ''}`, (source) => loadWeek(source, param));
  return (
    <Loaded state={state} label="Loading the share card" tiles={0}>
      {(data) => <Share data={data} />}
    </Loaded>
  );
}

function cardData(data: WeekData, topics: boolean): CardData {
  const t = totals(data.week);
  const m = metrics(data.week);
  const chosen = metrics(feedRollups(data.week)).chosen_for_you;
  const topTopics = TOPIC_IDS.filter((id) => (t.msByTopic[id] ?? 0) > 0)
    .sort((a, b) => (t.msByTopic[b] ?? 0) - (t.msByTopic[a] ?? 0))
    .slice(0, 3)
    .map((id) => TOPICS[id].label);
  const year = data.start.slice(0, 4);
  return {
    week: `Week ${String(isoWeek(data.start))} · ${rangeLabel(data.start, data.end)}, ${year}`,
    scope: COVERAGE_LABEL[data.settings.coverage],
    active: m.active_share === null ? '–' : share(m.active_share),
    sub: 'of time on screen went to creating, deep reading and learning.',
    byMode: t.msByMode,
    stats: [
      { label: 'Focus blocks', value: m.focus_blocks === null ? '–' : String(m.focus_blocks) },
      {
        label: 'Switches per hour',
        value: m.switches_per_hour === null ? '–' : String(Math.round(m.switches_per_hour)),
        gloss: 'Changes of activity of 30 s or more',
      },
      { label: 'Chosen for you', value: chosen === null ? '–' : share(chosen) },
    ],
    days: weekDays(data.start).map((day) => {
      const fd = feedDay(day, data.settings.timeZone);
      return { from: fd.start + 4 * 3_600_000, to: fd.end, spans: data.spans.get(day) ?? [] };
    }),
    topics: topics && topTopics.length > 0 ? topTopics.join(', ') : null,
  };
}

function Share({ data }: { data: WeekData }) {
  const toast = useToast();
  const [format, setFormat] = useState<CardFormat>('landscape');
  const [topics, setTopics] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [w, h] = CARD_SIZE[format];
  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return;
    drawCard(ctx, format, cardData(data, topics), readInk(el));
  }, [data, format, topics]);
  const name = `neuralfeed-week-${String(isoWeek(data.start))}-${String(w)}x${String(h)}.png`;
  const save = () => {
    canvas.current?.toBlob((blob) => {
      if (!blob) {
        toast({ text: 'The image couldn’t be made. Try again.' });
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      URL.revokeObjectURL(url);
      toast({ text: `Saved ${name}` });
    }, 'image/png');
  };
  return (
    <div className="page">
      <PageHeader
        eyebrow={`Week ${String(isoWeek(data.start))}`}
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
        <Switch
          label="Show topics"
          description="Off by default: topics can say more than you meant."
          checked={topics}
          onChange={setTopics}
        />
        <Button variant="primary" icon="download" onClick={save}>
          Save PNG
        </Button>
      </div>
      <div className={`share-preview share-preview-${format}`}>
        <canvas
          ref={canvas}
          width={w}
          height={h}
          className="share-canvas"
          role="img"
          aria-label={`Share card for week ${String(isoWeek(data.start))}, ${String(w)} by ${String(h)} pixels`}
        />
      </div>
    </div>
  );
}
