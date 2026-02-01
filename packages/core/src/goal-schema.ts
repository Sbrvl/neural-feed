import { z } from 'zod';
import { CategorySchema, PlatformSchema } from './domain';

// Apart from goals.ts, so pages that evaluate goals don't load zod; stored goals are checked here.

const GoalId = z.string().min(1).max(64);
const Share = z.number().min(0).max(1);
const DurationMs = z.number().int().nonnegative();

/**
 * What the user can aim for. Budgets cap minutes per platform or category per day; composition
 * goals cap or set a floor on a share; the bedtime goal caps feed time after bedtime (the bedtime
 * itself is a setting, because rollups are built with it).
 */
export const GoalSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('budget'),
    id: GoalId,
    target: z.discriminatedUnion('type', [
      z.object({ type: z.literal('platform'), platform: PlatformSchema }),
      z.object({ type: z.literal('category'), category: CategorySchema }),
    ]),
    maxMsPerDay: DurationMs.positive(),
  }),
  z.object({ kind: z.literal('chosen_for_you_cap'), id: GoalId, maxShare: Share }),
  z.object({ kind: z.literal('scroll_share_cap'), id: GoalId, maxShare: Share }),
  z.object({ kind: z.literal('active_share_min'), id: GoalId, minShare: Share }),
  z.object({ kind: z.literal('bedtime'), id: GoalId, allowanceMs: DurationMs }),
]);
export type Goal = z.infer<typeof GoalSchema>;
