import {
  CategoryScale,
  Chart,
  LineController,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
} from 'chart.js';
import type { Plugin } from 'chart.js';
import { useEffect, useRef, useState } from 'react';
import { formatSigned } from '../../ui/format';

Chart.register(LineController, LineElement, PointElement, LinearScale, CategoryScale, Tooltip);

export interface TrendPoint {
  label: string;
  relative: number;
}

const token = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** Writes "your usual" at the right end of the dashed zero line. */
const usualLabel: Plugin<'line'> = {
  id: 'usualLabel',
  afterDatasetsDraw(chart) {
    const { ctx, chartArea, scales } = chart;
    const y = scales.y?.getPixelForValue(0);
    if (y === undefined) return;
    ctx.save();
    ctx.fillStyle = token('--text-3');
    ctx.font = `12px ${token('--font-ui')}`;
    ctx.textAlign = 'right';
    ctx.fillText('your usual', chartArea.right, y - 6);
    ctx.restore();
  },
};

function useColorScheme(): string {
  const query = '(prefers-color-scheme: dark)';
  const [scheme, setScheme] = useState(() => (matchMedia(query).matches ? 'dark' : 'light'));
  useEffect(() => {
    const media = matchMedia(query);
    const update = () => {
      setScheme(media.matches ? 'dark' : 'light');
    };
    media.addEventListener('change', update);
    return () => {
      media.removeEventListener('change', update);
    };
  }, []);
  return scheme;
}

/** Board: Notion (quiet chart, one line, one reference). */
export function TrendChart({ points }: { points: TrendPoint[] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scheme = useColorScheme();
  useEffect(() => {
    if (!canvas.current) return;
    const accent = token('--accent');
    const muted = token('--text-3');
    const grid = token('--border');
    const chart = new Chart(canvas.current, {
      type: 'line',
      data: {
        labels: points.map((p) => p.label),
        datasets: [
          {
            label: 'vs your usual',
            data: points.map((p) => Math.round(p.relative * 100)),
            borderColor: accent,
            backgroundColor: accent,
            borderWidth: 2,
            pointRadius: 3,
            pointHoverRadius: 5,
            // Straight segments: nothing happened between two sessions worth drawing a curve for.
            tension: 0,
          },
          {
            label: 'your usual',
            data: points.map(() => 0),
            borderColor: muted,
            borderDash: [4, 4],
            borderWidth: 1,
            pointRadius: 0,
          },
        ],
      },
      options: {
        animation: matchMedia('(prefers-reduced-motion: reduce)').matches
          ? false
          : { duration: 240 },
        maintainAspectRatio: false,
        plugins: {
          tooltip: {
            filter: (item) => item.datasetIndex === 0,
            callbacks: { label: (item) => `${formatSigned(Number(item.raw) / 100)} vs your usual` },
          },
        },
        scales: {
          x: { grid: { display: false }, ticks: { color: muted } },
          y: {
            grid: { color: grid },
            border: { display: false },
            ticks: {
              color: muted,
              stepSize: 5,
              maxTicksLimit: 6,
              callback: (value) => formatSigned(Number(value) / 100),
            },
          },
        },
      },
      plugins: [usualLabel],
    });
    return () => {
      chart.destroy();
    };
  }, [points, scheme]);
  return (
    <div className="trend-chart">
      <canvas
        ref={canvas}
        role="img"
        aria-label={`Sensory share per session relative to your usual, from ${points[0]?.label ?? ''} to ${points.at(-1)?.label ?? ''}`}
      />
    </div>
  );
}
