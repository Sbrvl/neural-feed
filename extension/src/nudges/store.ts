import { storage } from '@wxt-dev/storage';
import { z } from 'zod';
import { GoalSchema, type Goal } from '@neuralfeed/core/goals';
import {
  DEFAULT_NUDGE_SETTINGS,
  LocalTimeSchema,
  NudgeSettingsSchema,
  QuietHoursSchema,
  ReminderSchema,
  type NotificationPrivacy,
  type NudgeSettings,
  type QuietHours,
  type Reminder,
} from './schema';

const MAX_REMINDERS = 50;
const MAX_GOALS = 50;

export const remindersItem = storage.defineItem<Reminder[]>('local:nudgeReminders', {
  fallback: [],
});
export const goalsItem = storage.defineItem<Goal[]>('local:goals', { fallback: [] });
export const nudgeSettingsItem = storage.defineItem<NudgeSettings>('local:nudgeSettings', {
  fallback: DEFAULT_NUDGE_SETTINGS,
});
/** Set by the Mac app bridge while the app is connected; notifications then go to the app. */
export const desktopConnectedItem = storage.defineItem<boolean>('local:desktopConnected', {
  fallback: false,
});

/** Keeps the entries that pass `schema`; reports the rest, which are never used. */
function valid<T>(schema: z.ZodType<T>, values: readonly unknown[], what: string): T[] {
  return values.flatMap((value) => {
    const parsed = schema.safeParse(value);
    if (!parsed.success) console.warn(`Ignoring an invalid ${what}`, parsed.error.issues);
    return parsed.success ? [parsed.data] : [];
  });
}

export async function listReminders(): Promise<Reminder[]> {
  return valid(ReminderSchema, await remindersItem.getValue(), 'reminder');
}

/** Creates or replaces a reminder by id; throws a ZodError for an invalid one. */
export async function saveReminder(input: Reminder): Promise<void> {
  const reminder = ReminderSchema.parse(input);
  const others = (await remindersItem.getValue()).filter((r) => r.id !== reminder.id);
  if (others.length >= MAX_REMINDERS) throw new RangeError(`At most ${MAX_REMINDERS} reminders`);
  await remindersItem.setValue([...others, reminder]);
}

export async function removeReminder(id: string): Promise<void> {
  await remindersItem.setValue((await remindersItem.getValue()).filter((r) => r.id !== id));
}

export async function listGoals(): Promise<Goal[]> {
  return valid(GoalSchema, await goalsItem.getValue(), 'goal');
}

/** Creates or replaces a goal by id; throws a ZodError for an invalid one. */
export async function saveGoal(input: Goal): Promise<void> {
  const goal = GoalSchema.parse(input);
  const others = (await goalsItem.getValue()).filter((g) => g.id !== goal.id);
  if (others.length >= MAX_GOALS) throw new RangeError(`At most ${MAX_GOALS} goals`);
  await goalsItem.setValue([...others, goal]);
}

export async function removeGoal(id: string): Promise<void> {
  await goalsItem.setValue((await goalsItem.getValue()).filter((g) => g.id !== id));
}

export async function loadNudgeSettings(): Promise<NudgeSettings> {
  const parsed = NudgeSettingsSchema.safeParse(await nudgeSettingsItem.getValue());
  if (parsed.success) return parsed.data;
  console.warn('Ignoring invalid nudge settings', parsed.error.issues);
  return DEFAULT_NUDGE_SETTINGS;
}

async function updateSettings(change: Partial<NudgeSettings>): Promise<void> {
  await nudgeSettingsItem.setValue(
    NudgeSettingsSchema.parse({ ...(await loadNudgeSettings()), ...change }),
  );
}

/** The evening wrap-up's local time, such as `21:00`, or null to turn it off. */
export const setWrapUpTime = async (time: string | null) =>
  updateSettings({ wrapUpAt: time === null ? null : LocalTimeSchema.parse(time) });
export const setWeeklyReadout = (on: boolean) => updateSettings({ weeklyReadout: on });
export const setGoalNudges = (on: boolean) => updateSettings({ goalNudges: on });
/** "Notification privacy" in Settings: `details` (the default) or `generic`. */
export const setNotificationPrivacy = (privacy: NotificationPrivacy) =>
  updateSettings({ notificationPrivacy: privacy });
export const setQuietHours = async (quiet: QuietHours | null) =>
  updateSettings({ quietHours: quiet === null ? null : QuietHoursSchema.parse(quiet) });
