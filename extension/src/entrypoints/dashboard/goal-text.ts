import type { Goal } from '@neuralfeed/core/goals';
import { PLATFORM_LABELS } from '@neuralfeed/core/labels';
import { duration } from '@neuralfeed/ui';

const pct = (share: number) => `${String(Math.round(share * 100))}%`;

/** How a goal reads in Settings: a title and what it covers. */
export const GOAL_KINDS_TEXT = {
  title(goal: Goal): string {
    switch (goal.kind) {
      case 'budget':
        return `${goal.target.type === 'platform' ? PLATFORM_LABELS[goal.target.platform] : goal.target.category}: at most ${duration(goal.maxMsPerDay)} a day`;
      case 'chosen_for_you_cap':
        return `Chosen for you: at most ${pct(goal.maxShare)}`;
      case 'scroll_share_cap':
        return `Scrolling: at most ${pct(goal.maxShare)} of time on screen`;
      case 'active_share_min':
        return `Active share: at least ${pct(goal.minShare)}`;
      case 'bedtime':
        return goal.allowanceMs === 0
          ? 'Nothing after bedtime'
          : `At most ${duration(goal.allowanceMs)} after bedtime`;
    }
  },
  scope(goal: Goal): string {
    return goal.kind === 'budget' || goal.kind === 'chosen_for_you_cap'
      ? 'Feeds, each day'
      : 'Each day';
  },
};
