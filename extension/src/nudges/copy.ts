import type { Goal, GoalCrossing } from '@neuralfeed/core/goals';
import type { Intention } from '@neuralfeed/core/domain';
import { formatDuration, formatShare, MODE_LABELS, PLATFORM_LABELS } from '@neuralfeed/core/labels';
import type { Reminder } from './schema';

/**
 * Notification and card copy. One line about behaviour, never a judgement of the person, no
 * health or brain claims (D31, D32, D42); copy.test.ts checks every template against FORBIDDEN.
 */
export interface Copy {
  title: string;
  body: string;
}

/** Words and marks no generated copy may contain (D31 and the design's copy rules). */
export const FORBIDDEN = [
  /brain/i,
  /attention span/i,
  /health/i,
  /addict/i,
  /dopamine/i,
  /\bwast(e|ed|ing)\b/i,
  /\bshould\b/i,
  /\bbad\b/i,
  /\bguilt/i,
  /\bshame/i,
  /\bstreak/i,
  /too much/i,
  /!/,
  /\p{Extended_Pictographic}/u,
];

/** How the reports say what their numbers cover (the design's SCOPE_LABEL). */
export type ScopeLabel = 'in Chrome' | 'whole Mac';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function daysLabel(days: readonly number[]): string {
  const set = [...new Set(days)].sort();
  if (set.length === 7) return 'every day';
  if (set.join() === '1,2,3,4,5') return 'weekdays';
  if (set.join() === '0,6') return 'weekends';
  return set.map((day) => DAY_NAMES[day]).join(', ');
}

/** When a reminder comes, as the design's reminder list says it: "14:00 weekdays". */
export function reminderWhen(reminder: Reminder): string {
  switch (reminder.kind) {
    case 'time':
      return `${reminder.at} ${daysLabel(reminder.days)}`;
    case 'interval':
      return `${reminder.everyMinutes} min on screen`;
    case 'behaviour':
      return reminder.trigger.type === 'mode'
        ? `after ${reminder.trigger.minutes} min ${MODE_LABELS[reminder.trigger.mode]}`
        : `on opening ${reminder.trigger.domain}`;
  }
}

/** The user's text as a sentence: their words, with a full stop when they gave none. */
const sentence = (text: string) => (/[.?]$/.test(text) ? text : `${text}.`);

const INTENTION_ECHO: Readonly<Record<Intention, string>> = {
  check: 'You came to check something.',
  catch_up: 'You came to catch up.',
  pass_time: 'You came to pass time.',
  learn: 'You came to learn something.',
};

/** "14:00 weekdays: what is the plan for the afternoon?", with the intention echo when asked. */
export function reminderCopy(reminder: Reminder, intention: Intention | null = null): Copy {
  const text = sentence(reminder.text);
  const echo = intention === null ? '' : ` ${INTENTION_ECHO[intention]}`;
  return {
    title: 'Reminder',
    body: `${reminderWhen(reminder)}: ${text.charAt(0).toLowerCase()}${text.slice(1)}${echo}`,
  };
}

/** The card's own lines: the header names the trigger, the title is the user's text. */
export function cardCopy(reminder: Reminder, intention: Intention | null): Copy {
  return {
    title: sentence(reminder.text),
    body: intention === null ? '' : INTENTION_ECHO[intention],
  };
}

/** A daily limit on the site a budget goal covers: the goal is then the limit's warning step. */
export interface LimitStep {
  domain: string;
  dailyMinutes: number;
}

function goalTarget(goal: Goal): string {
  switch (goal.kind) {
    case 'budget':
      return `up to ${formatDuration(goal.maxMsPerDay)} a day`;
    case 'chosen_for_you_cap':
    case 'scroll_share_cap':
      return `up to ${formatShare(goal.maxShare)} a day`;
    case 'active_share_min':
      return `at least ${formatShare(goal.minShare)} a day`;
    case 'bedtime':
      return `up to ${formatDuration(goal.allowanceMs)} a day`;
  }
}

/**
 * A goal crossing: a cap or budget passed asks "Keep going?" (D32); a minimum reached says so
 * once. Nothing is ever sent for a goal missed.
 */
export function goalCopy(
  goal: Goal,
  crossing: GoalCrossing,
  scope: ScopeLabel,
  limit: LimitStep | null = null,
): Copy {
  const { value } = crossing;
  if (limit !== null)
    return {
      title: `${formatDuration(value)} on ${limit.domain} so far. Keep going?`,
      body: `The limit is ${limit.dailyMinutes} min a day.`,
    };
  const body = `Your goal is ${goalTarget(goal)}.`;
  switch (goal.kind) {
    case 'budget':
      return {
        title:
          goal.target.type === 'platform'
            ? `${formatDuration(value)} on ${PLATFORM_LABELS[goal.target.platform]} today. Keep going?`
            : `${formatDuration(value)} on ${goal.target.category.replaceAll('_', ' ')} sites today. Keep going?`,
        body,
      };
    case 'chosen_for_you_cap':
      return {
        title: `${formatShare(value)} of today's feed time was chosen for you. Keep going?`,
        body,
      };
    case 'scroll_share_cap':
      return { title: `${formatShare(value)} of today was scrolling. Keep going?`, body };
    case 'bedtime':
      return { title: `${formatDuration(value)} in feeds after bedtime. Keep going?`, body };
    case 'active_share_min':
      return {
        title: 'Goal met',
        body: `Active share ${scope} reached ${formatShare(value)} today.`,
      };
  }
}

export interface ReportNumbers {
  activeShare: number | null;
  focusBlocks: number | null;
  attendedMs: number;
}

function numbers({ activeShare, focusBlocks, attendedMs }: ReportNumbers): string {
  if (activeShare === null) return `${formatDuration(attendedMs)} on screen`;
  const blocks = focusBlocks ?? 0;
  return `${formatShare(activeShare)} active, ${blocks} focus ${blocks === 1 ? 'block' : 'blocks'}`;
}

/** "Today, in Chrome: 32% active, 2 focus blocks." */
export function wrapUpCopy(report: ReportNumbers, scope: ScopeLabel): Copy {
  return { title: 'Today', body: `Today, ${scope}: ${numbers(report)}.` };
}

/** "Week 51, in Chrome: 38% active, 9 focus blocks. Your readout is ready." */
export function weeklyCopy(week: number, report: ReportNumbers, scope: ScopeLabel): Copy {
  return {
    title: `Week ${week}`,
    body: `Week ${week}, ${scope}: ${numbers(report)}. Your readout is ready.`,
  };
}
