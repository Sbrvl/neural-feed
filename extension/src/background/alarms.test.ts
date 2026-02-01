import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { openDatabase } from '../storage/db';
import * as retention from '../storage/retention';
import { RETENTION_ALARM, scheduleRetention } from './alarms';

const alarm = (name: string) => ({ name, scheduledTime: 0 }) as Browser.alarms.Alarm;

beforeEach(() => {
  fakeBrowser.reset();
});

describe('retention alarm', () => {
  it('schedules a daily sweep once and runs it when the alarm fires', async () => {
    const sweep = vi.spyOn(retention, 'deleteExpiredRawEvents').mockResolvedValue(0);
    const db = openDatabase('alarms');
    await scheduleRetention(db, () => 'UTC');
    await scheduleRetention(db, () => 'UTC');
    expect(await fakeBrowser.alarms.getAll()).toEqual([
      expect.objectContaining({ name: RETENTION_ALARM, periodInMinutes: 1_440 }),
    ]);

    await fakeBrowser.alarms.onAlarm.trigger(alarm('other'));
    expect(sweep).not.toHaveBeenCalled();
    await fakeBrowser.alarms.onAlarm.trigger(alarm(RETENTION_ALARM));
    await vi.waitFor(() => {
      expect(sweep).toHaveBeenCalledWith(expect.anything(), expect.any(Number), 'UTC');
    });
    (await db).close();
  });

  it('logs a failed sweep', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await scheduleRetention(Promise.reject(new Error('no db')), () => 'UTC');
    await fakeBrowser.alarms.onAlarm.trigger(alarm(RETENTION_ALARM));
    await vi.waitFor(() => {
      expect(error).toHaveBeenCalledWith(
        'NeuralFeed could not delete expired raw events',
        expect.any(Error),
      );
    });
  });
});
