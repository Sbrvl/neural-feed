import { z } from 'zod';

/** Zod mirror of API contract v1 (docs/plan.md). Field names must match the service's Pydantic models. */

export const NETWORKS = [
  'visual',
  'somatomotor',
  'dorsal_attention',
  'salience',
  'limbic',
  'control',
  'default_mode',
] as const;
export type Network = (typeof NETWORKS)[number];

export const METRICS = [
  'network_coordination',
  'control_share',
  'cognitive_dynamism',
  'internal_control_balance',
  'sensory_dominance',
  'sensory_fragmentation',
  'salience_capture',
] as const;
export type Metric = (typeof METRICS)[number];

const unit = z.number().min(0).max(1);
const byNetwork = <T extends z.ZodType>(value: T) =>
  z.object(Object.fromEntries(NETWORKS.map((n) => [n, value])) as Record<Network, T>);

export const clipIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

export const analysisResultSchema = z.object({
  clip_id: clipIdSchema,
  scoring_version: z.string().min(1),
  backend: z.enum(['tribe', 'mock']),
  modality: z.enum(['audiovisual', 'audio']),
  duration_s: z.number().positive(),
  networks: byNetwork(z.number().nonnegative()),
  sensory_share: unit,
  metrics: z.object(
    Object.fromEntries(METRICS.map((m) => [m, unit])) as Record<Metric, typeof unit>,
  ),
  profile: z.enum(['sensory_led', 'control_led', 'default_mode_led', 'balanced']),
  timeseries: z.object({
    step_s: z.number().positive(),
    series: byNetwork(z.array(z.number())),
  }),
});
export type AnalysisResult = z.infer<typeof analysisResultSchema>;

export const infoSchema = z.object({
  api_version: z.literal('v1'),
  scoring_version: z.string().min(1),
  backend: z.enum(['tribe', 'mock']),
});
export type ServerInfo = z.infer<typeof infoSchema>;

export const errorBodySchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    request_id: z.string(),
  }),
});
