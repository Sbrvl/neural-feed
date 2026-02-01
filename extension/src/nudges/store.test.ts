import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { DEFAULT_NUDGE_SETTINGS, type Reminder } from './schema';
import {
  listGoals,
  listReminders,
  loadNudgeSettings,
  nudgeSettingsItem,
  remindersItem,
  removeGoal,
  removeReminder,
  saveGoal,
  saveReminder,
  setNotificationPrivacy,
  setQuietHours,
  setWeeklyReadout,
  setWrapUpTime,
} from './store';

const reminder: Reminder = {
  kind: 'interval',
  id: 'i',
  text: 'Time for a break?',
  enabled: true,
  everyMinutes: 60,
};

beforeEach(() => {
  fakeBrowser.reset();
});

describe('reminders', () => {
  it('creates, updates by id and deletes', async () => {
    await saveReminder(reminder);
    await saveReminder({ ...reminder, everyMinutes: 90 });
    expect(await listReminders()).toEqual([{ ...reminder, everyMinutes: 90 }]);
    await removeReminder('i');
    expect(await listReminders()).toEqual([]);
  });

  it('refuses invalid reminders', async () => {
    await expect(saveReminder({ ...reminder, text: 'two\nlines' })).rejects.toThrow();
    await expect(saveReminder({ ...reminder, everyMinutes: 1 })).rejects.toThrow();
    await expect(
      saveReminder({ kind: 'time', id: 't', text: 'x', enabled: true, days: [1], at: '25:00' }),
    ).rejects.toThrow();
    await expect(
      saveReminder({
        kind: 'behaviour',
        id: 'b',
        text: 'x',
        enabled: true,
        trigger: { type: 'site', domain: 'www.reddit.com' },
        echoIntention: false,
      }),
    ).rejects.toThrow();
  });

  it('ignores stored entries that no longer parse', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await remindersItem.setValue([reminder, { ...reminder, id: '' }]);
    expect(await listReminders()).toEqual([reminder]);
    expect(warn).toHaveBeenCalled();
  });
});

describe('goals', () => {
  it('creates, validates and deletes', async () => {
    const goal = { kind: 'scroll_share_cap', id: 'g', maxShare: 0.3 } as const;
    await saveGoal(goal);
    expect(await listGoals()).toEqual([goal]);
    await expect(saveGoal({ ...goal, maxShare: 2 })).rejects.toThrow();
    await removeGoal('g');
    expect(await listGoals()).toEqual([]);
  });
});

describe('notification privacy', () => {
  it('shows details by default, can be made generic, and survives settings saved before it', async () => {
    expect((await loadNudgeSettings()).notificationPrivacy).toBe('details');
    await setNotificationPrivacy('generic');
    expect((await loadNudgeSettings()).notificationPrivacy).toBe('generic');
    // Settings stored before the privacy setting existed.
    const older = { wrapUpAt: null, weeklyReadout: false, goalNudges: false, quietHours: null };
    await nudgeSettingsItem.setValue(older as typeof DEFAULT_NUDGE_SETTINGS);
    expect(await loadNudgeSettings()).toEqual({
      ...DEFAULT_NUDGE_SETTINGS,
      weeklyReadout: false,
    });
  });
});

describe('settings', () => {
  it('starts with the Sunday readout on and everything else off', async () => {
    expect(await loadNudgeSettings()).toEqual(DEFAULT_NUDGE_SETTINGS);
    expect(DEFAULT_NUDGE_SETTINGS.weeklyReadout).toBe(true);
  });

  it('sets the wrap-up time, the weekly toggle and quiet hours', async () => {
    await setWrapUpTime('21:00');
    await setWeeklyReadout(false);
    await setQuietHours({ start: '22:00', end: '07:00' });
    expect(await loadNudgeSettings()).toEqual({
      ...DEFAULT_NUDGE_SETTINGS,
      wrapUpAt: '21:00',
      weeklyReadout: false,
      quietHours: { start: '22:00', end: '07:00' },
    });
    await setWrapUpTime(null);
    expect((await loadNudgeSettings()).wrapUpAt).toBeNull();
    await expect(setWrapUpTime('9pm')).rejects.toThrow();
    await expect(setQuietHours({ start: '22:00', end: '22:00' })).rejects.toThrow();
  });
});
