import { MODES } from '@neuralfeed/core/constants';
import { dayKey } from '@neuralfeed/core/time';
import { openDatabase } from '../../storage/db';

const today = () => dayKey(Date.now(), Intl.DateTimeFormat().resolvedOptions().timeZone);

function save(name: string, type: string, body: string): string {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
  return name;
}

/** Everything stored, as one JSON file: daily totals and the raw records of the last 30 days. */
export async function exportJson(): Promise<string> {
  const db = await openDatabase();
  try {
    const [daily, visits, sessions, impressions, items] = await Promise.all([
      db.getAll('daily'),
      db.getAll('visits'),
      db.getAll('sessions'),
      db.getAll('impressions'),
      db.getAll('items'),
    ]);
    const body = JSON.stringify(
      { exportedAt: new Date().toISOString(), daily, visits, sessions, impressions, items },
      null,
      2,
    );
    return save(`neuralfeed-export-${today()}.json`, 'application/json', body);
  } finally {
    db.close();
  }
}

/** Daily totals as CSV, one row per day and scope, minutes per mode in columns. */
export async function exportCsv(): Promise<string> {
  const db = await openDatabase();
  try {
    const daily = await db.getAll('daily');
    const header = [
      'day',
      'scope',
      'attended_min',
      'posts',
      'after_bedtime_min',
      'switches',
      ...MODES.map((m) => `${m}_min`),
    ];
    const min = (ms: number) => (ms / 60_000).toFixed(1);
    const rows = daily.map((r) =>
      [
        r.day,
        r.scope,
        min(r.attendedMs),
        String(r.impressions),
        min(r.afterBedtimeMs),
        String(r.switches),
        ...MODES.map((m) => min(r.msByMode[m])),
      ].join(','),
    );
    return save(
      `neuralfeed-export-${today()}.csv`,
      'text/csv',
      [header.join(','), ...rows].join('\n'),
    );
  } finally {
    db.close();
  }
}
