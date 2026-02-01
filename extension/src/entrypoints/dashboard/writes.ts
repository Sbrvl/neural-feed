/**
 * The dashboard's writes. Each checks its value with zod, which loads with the first change the
 * user makes, so pages that only show settings don't carry it.
 */

type Fn = (...args: never[]) => unknown;

function later<M extends Record<K, Fn>, K extends keyof M>(load: () => Promise<M>, key: K) {
  return async (...args: Parameters<M[K]>): Promise<Awaited<ReturnType<M[K]>>> => {
    const run = (await load())[key] as (...args: Parameters<M[K]>) => ReturnType<M[K]>;
    return Promise.resolve(run(...args));
  };
}

const focus = () => import('../../focus/store');
const nudges = () => import('../../nudges/store');
const scopes = () => import('../../background/scopes');

export const saveRule = later(focus, 'saveRule');
export const removeRule = later(focus, 'removeRule');
export const setSwitch = later(focus, 'setSwitch');
export const setFocusList = later(focus, 'setFocusList');
export const startFocusSession = later(focus, 'startFocusSession');
export const stopFocusSession = later(focus, 'stopFocusSession');

export const saveGoal = later(nudges, 'saveGoal');
export const removeGoal = later(nudges, 'removeGoal');
export const saveReminder = later(nudges, 'saveReminder');
export const removeReminder = later(nudges, 'removeReminder');
export const setWrapUpTime = later(nudges, 'setWrapUpTime');
export const setWeeklyReadout = later(nudges, 'setWeeklyReadout');
export const setGoalNudges = later(nudges, 'setGoalNudges');
export const setNotificationPrivacy = later(nudges, 'setNotificationPrivacy');

export const saveTrackingSettings = later(scopes, 'saveTrackingSettings');
