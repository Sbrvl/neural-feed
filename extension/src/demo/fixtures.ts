import { METRICS, NETWORKS } from '../api/schema';
import type { AnalysisResult, Metric, Network } from '../api/schema';

/** Bundled sample results: demo mode shows these instead of calling a server. */

type Profile = AnalysisResult['profile'];

// RMS magnitude per network, in NETWORKS order, for twelve imagined clips.
const SAMPLES: readonly { profile: Profile; magnitudes: readonly number[]; duration: number }[] = [
  {
    profile: 'sensory_led',
    magnitudes: [1.12, 0.94, 0.41, 0.38, 0.22, 0.35, 0.31],
    duration: 14.5,
  },
  { profile: 'sensory_led', magnitudes: [1.31, 0.88, 0.37, 0.44, 0.2, 0.29, 0.27], duration: 9 },
  { profile: 'balanced', magnitudes: [0.82, 0.61, 0.52, 0.47, 0.3, 0.55, 0.58], duration: 31 },
  { profile: 'control_led', magnitudes: [0.64, 0.42, 0.58, 0.51, 0.27, 0.88, 0.49], duration: 45 },
  { profile: 'sensory_led', magnitudes: [1.05, 1.02, 0.39, 0.41, 0.25, 0.33, 0.3], duration: 11 },
  {
    profile: 'default_mode_led',
    magnitudes: [0.58, 0.39, 0.33, 0.4, 0.36, 0.52, 0.91],
    duration: 52,
  },
  { profile: 'balanced', magnitudes: [0.79, 0.66, 0.49, 0.46, 0.29, 0.51, 0.55], duration: 24 },
  { profile: 'sensory_led', magnitudes: [1.22, 0.97, 0.44, 0.5, 0.21, 0.31, 0.26], duration: 7.5 },
  { profile: 'control_led', magnitudes: [0.7, 0.45, 0.61, 0.49, 0.24, 0.84, 0.53], duration: 38 },
  { profile: 'balanced', magnitudes: [0.86, 0.7, 0.5, 0.45, 0.31, 0.5, 0.52], duration: 19 },
  { profile: 'sensory_led', magnitudes: [1.17, 0.9, 0.42, 0.47, 0.23, 0.34, 0.29], duration: 12 },
  {
    profile: 'default_mode_led',
    magnitudes: [0.61, 0.43, 0.35, 0.38, 0.34, 0.55, 0.87],
    duration: 47,
  },
];

const STEP_S = 1.5;

const round = (value: number) => Math.round(value * 1000) / 1000;
const share = (part: number, whole: number) => round(whole === 0 ? 0 : part / whole);

/** A deterministic z-scored wave per network: plausible shape, no meaning. */
function series(seed: number, steps: number): Record<Network, number[]> {
  return Object.fromEntries(
    NETWORKS.map((network, n) => [
      network,
      Array.from({ length: steps }, (_, t) =>
        round(Math.SQRT2 * Math.sin((t + seed) * (0.45 + n * 0.07) + n)),
      ),
    ]),
  ) as Record<Network, number[]>;
}

function metricsFor(m: Record<Network, number>, seed: number): Record<Metric, number> {
  const sensory = m.visual + m.somatomotor;
  const values: Record<Metric, number> = {
    network_coordination: round(0.3 + ((seed * 37) % 50) / 100),
    control_share: share(m.control, m.control + sensory),
    cognitive_dynamism: share(m.control + m.default_mode, m.control + m.default_mode + sensory),
    internal_control_balance: round(
      1 - Math.abs(m.default_mode - m.control) / (m.default_mode + m.control),
    ),
    sensory_dominance: share(sensory, sensory + m.control + m.default_mode),
    sensory_fragmentation: round(0.2 + ((seed * 53) % 60) / 100),
    salience_capture: share(m.salience, m.salience + m.control),
  };
  return Object.fromEntries(METRICS.map((metric) => [metric, values[metric]])) as Record<
    Metric,
    number
  >;
}

function build(index: number): AnalysisResult {
  const sample = SAMPLES[index % SAMPLES.length];
  if (!sample) throw new Error('No demo samples are defined.');
  const networks = Object.fromEntries(
    NETWORKS.map((network, n) => [network, sample.magnitudes[n] ?? 0]),
  ) as Record<Network, number>;
  const total = NETWORKS.reduce((sum, network) => sum + networks[network], 0);
  return {
    clip_id: `demo-${index}`,
    scoring_version: '1.0.0',
    backend: 'mock',
    modality: 'audiovisual',
    duration_s: sample.duration,
    networks,
    sensory_share: share(networks.visual + networks.somatomotor, total),
    metrics: metricsFor(networks, index + 1),
    profile: sample.profile,
    timeseries: { step_s: STEP_S, series: series(index, Math.floor(sample.duration / STEP_S)) },
  };
}

export const DEMO_RESULTS: readonly AnalysisResult[] = SAMPLES.map((_, index) => build(index));

/** The demo result for the nth clip of a session, carrying the clip's own id. */
export function demoResult(clipId: string, n: number): AnalysisResult {
  return { ...build(n), clip_id: clipId };
}
