import { describe, expect, it } from 'vitest';
import { INTENTIONS, MODES, PLATFORMS } from '@neuralfeed/core/domain';
import type { Goal } from '@neuralfeed/core/goals';
import {
  cardCopy,
  FORBIDDEN,
  goalCopy,
  reminderCopy,
  weeklyCopy,
  wrapUpCopy,
  type Copy,
} from './copy';
import type { Reminder } from './schema';

const MIN = 60_000;
const reminders: Reminder[] = [
  {
    kind: 'time',
    id: 't',
    text: 'What is the plan for the afternoon?',
    enabled: true,
    days: [1, 2, 3, 4, 5],
    at: '14:00',
  },
  { kind: 'time', id: 'w', text: 'Stretch', enabled: true, days: [0, 6], at: '09:30' },
  { kind: 'time', id: 'd', text: 'Stretch', enabled: true, days: [1, 3], at: '09:30' },
  { kind: 'interval', id: 'i', text: 'Time for a break?', enabled: true, everyMinutes: 60 },
  ...MODES.map((mode): Reminder => ({
    kind: 'behaviour',
    id: mode,
    text: 'Is this still what you wanted?',
    enabled: true,
    trigger: { type: 'mode', mode, minutes: 20 },
    echoIntention: true,
  })),
  {
    kind: 'behaviour',
    id: 's',
    text: 'Still on the task you opened this for?',
    enabled: true,
    trigger: { type: 'site', domain: 'linkedin.com' },
    echoIntention: true,
  },
];
const goals: Goal[] = [
  ...PLATFORMS.map((platform): Goal => ({
    kind: 'budget',
    id: platform,
    target: { type: 'platform', platform },
    maxMsPerDay: 45 * MIN,
  })),
  {
    kind: 'budget',
    id: 'c',
    target: { type: 'category', category: 'social' },
    maxMsPerDay: 30 * MIN,
  },
  { kind: 'chosen_for_you_cap', id: 'cfy', maxShare: 0.6 },
  { kind: 'scroll_share_cap', id: 'sc', maxShare: 0.3 },
  { kind: 'active_share_min', id: 'a', minShare: 0.4 },
  { kind: 'bedtime', id: 'b', allowanceMs: 60 * MIN },
];

function every(): Copy[] {
  const copies: Copy[] = [];
  for (const reminder of reminders)
    for (const intention of [null, ...INTENTIONS])
      copies.push(reminderCopy(reminder, intention), cardCopy(reminder, intention));
  for (const goal of goals)
    for (const scope of ['in Chrome', 'whole Mac'] as const) {
      const kind = goal.kind === 'active_share_min' ? 'met' : 'exceeded';
      const value =
        goal.kind.endsWith('share_cap') || goal.kind === 'active_share_min' ? 0.7 : 50 * MIN;
      copies.push(goalCopy(goal, { goalId: goal.id, kind, value }, scope));
      copies.push(
        goalCopy(goal, { goalId: goal.id, kind, value }, scope, {
          domain: 'tiktok.com',
          dailyMinutes: 30,
        }),
      );
    }
  for (const report of [
    { activeShare: 0.32, focusBlocks: 2, attendedMs: 300 * MIN },
    { activeShare: 0.4, focusBlocks: 1, attendedMs: 30 * MIN },
    { activeShare: null, focusBlocks: null, attendedMs: 5 * MIN },
  ])
    for (const scope of ['in Chrome', 'whole Mac'] as const)
      copies.push(wrapUpCopy(report, scope), weeklyCopy(51, report, scope));
  return copies;
}

describe('copy rules', () => {
  it('never judges, never claims health or brain effects, no exclamation or emoji', () => {
    for (const { title, body } of every())
      for (const pattern of FORBIDDEN) {
        expect(title).not.toMatch(pattern);
        expect(body).not.toMatch(pattern);
      }
  });

  it('keeps every line to one line', () => {
    for (const { title, body } of every()) expect(`${title}${body}`).not.toMatch(/\n/);
  });
});

describe('copy', () => {
  it('says reminders the way the design does', () => {
    expect(reminderCopy(reminders[0] as Reminder)).toEqual({
      title: 'Reminder',
      body: '14:00 weekdays: what is the plan for the afternoon?',
    });
    expect(reminderCopy(reminders[1] as Reminder).body).toBe('09:30 weekends: stretch.');
    expect(reminderCopy(reminders[2] as Reminder).body).toBe('09:30 Mon, Wed: stretch.');
    expect(reminderCopy(reminders[3] as Reminder).body).toBe('60 min on screen: time for a break?');
    expect(reminderCopy(reminders.at(-1) as Reminder, 'check').body).toBe(
      'on opening linkedin.com: still on the task you opened this for? You came to check something.',
    );
  });

  it('asks rather than scolds when a goal is passed, and names the limit when there is one', () => {
    const youtube = goals[0] as Goal;
    expect(
      goalCopy(youtube, { goalId: 'youtube', kind: 'exceeded', value: 50 * MIN }, 'in Chrome'),
    ).toEqual({
      title: '50 min on YouTube today. Keep going?',
      body: 'Your goal is up to 45 min a day.',
    });
    expect(
      goalCopy(youtube, { goalId: 'youtube', kind: 'exceeded', value: 20 * MIN }, 'in Chrome', {
        domain: 'youtube.com',
        dailyMinutes: 30,
      }),
    ).toEqual({
      title: '20 min on youtube.com so far. Keep going?',
      body: 'The limit is 30 min a day.',
    });
  });

  it('labels reports with their scope', () => {
    const report = { activeShare: 0.38, focusBlocks: 9, attendedMs: 1 };
    expect(weeklyCopy(51, report, 'in Chrome')).toEqual({
      title: 'Week 51',
      body: 'Week 51, in Chrome: 38% active, 9 focus blocks. Your readout is ready.',
    });
    expect(wrapUpCopy({ ...report, focusBlocks: 1 }, 'whole Mac').body).toBe(
      'Today, whole Mac: 38% active, 1 focus block.',
    );
  });
});
