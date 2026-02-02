// Fails when two screens would contradict each other. Every figure comes from the one event log in
// src/data.ts; this checks the derived figures against that log and against each other.
// Run: node scripts/check-data.ts (Node 22.18 or later strips the types).

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as d from '../src/data.ts';

const failures: string[] = [];
const check = (ok: boolean, what: string) => {
  if (!ok) failures.push(what);
};
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const len = (s: d.Span) => s.end - s.start;
const pct = (x: number) => Math.round(x * 100) + '%';
const minutesOn = (days: d.Span[][], site: string) => sum(days.flat().filter((s) => s.site === site).map(len));

// Focus blocks on a site never add up to more than the site's time.
for (const [scope, days] of [['Chrome', d.WEEK_DAYS], ['Mac', d.MAC_WEEK_DAYS]] as const) {
  const focus = new Map<string, number>();
  for (const day of days) for (const f of d.summarise(day).focus) focus.set(f.site, (focus.get(f.site) ?? 0) + len(f));
  for (const [site, m] of focus) check(m <= minutesOn(days, site), `${scope}: focus blocks on ${site} (${m} min) exceed its time (${minutesOn(days, site)} min)`);
}
for (const s of d.SITES) check(s.minutes === minutesOn(d.WEEK_DAYS, s.domain), `Sites: ${s.domain} shows ${s.minutes} min, the log has ${minutesOn(d.WEEK_DAYS, s.domain)}`);
check(d.SITE_TOTALS.restMinutes + sum(d.SITES.map((s) => s.minutes)) === d.DAYWEEK.attended, 'Sites: shown plus the rest is not the week on screen');

// Feed minutes are the same on every screen.
const feed = d.WEEK.feedMinutes;
check(sum(d.PLATFORMS.map((p) => p.minutes)) === feed, 'Feeds: platform minutes do not add up to feed time');
check(sum(d.DAILY.feedMinutes) === feed, 'Feeds: daily minutes do not add up to feed time');
check(sum(d.HOURS) === feed, 'Feeds: hours do not add up to feed time');
check(sum(d.DAY_HOURS.flat()) === feed, 'Feeds: the day-by-hour grid does not add up to feed time');
check(sum(d.SESSIONS.map((s) => s.minutes)) === feed, 'Feeds: sessions do not add up to feed time');
check(d.SESSIONS.length === d.WEEK.sessions, 'Feeds: session count differs from the list');
for (const p of d.PLATFORMS) {
  check(p.minutes === minutesOn(d.WEEK_DAYS, p.host), `${p.name}: platform minutes differ from ${p.host} on Sites`);
  check(d.SESSIONS.filter((s) => s.platform === p.id).length === p.sessions, `${p.name}: session count differs from the session list`);
  check(sum(p.topCreators.map(([, m]) => m)) <= p.minutes, `${p.name}: top creators take more time than the platform`);
  check(Math.abs(sum(p.formats.map(([, v]) => v)) - 1) < 0.011, `${p.name}: format shares do not add up to 100%`);
}
for (const c of d.CREATORS) check(c.minutes <= d.WEEK.feedMinutes, `Creators: ${c.handle} has more time than all feeds`);
check(d.WEEK.lastWeekFeedMinutes === sum(d.PLATFORMS.map((p) => p.lastWeekMinutes)), 'Feeds: last week per platform does not add up to last week');
const change = Math.abs(d.WEEK.feedMinutes - d.WEEK.lastWeekFeedMinutes);
check(d.WEEK.sentence.startsWith(`${change} min`), `Feeds hero says "${d.WEEK.sentence}", the change is ${change} min`);
check(d.WEEK.longestSession === Math.max(...d.DAILY.longestSession), 'Feeds: longest session differs from the daily longest');
check(d.WEEK.afterBedtime === sum(d.DAILY.afterBedtime), 'Feeds: after-bedtime days do not add up');
check(d.GOALS.find((g) => g.id === 'bedtime')!.current === d.WEEK.afterBedtime, 'Goals: after bedtime differs from the week');
check(d.SUGGESTED_GOAL.why.includes(String(d.WEEK.afterBedtime)), 'Suggested goal quotes another after-bedtime total');

// Hidden features, blocked sites and paused feeds have no time, no sessions and no format growth.
const hidden = (platform: d.PlatformId, id: string) => d.PLATFORM_CONTROLS[platform].features.some((f) => f.id === id && f.on);
const shortVideo = (id: d.PlatformId) => d.platformById(id)!.formats.some(([f]) => f === 'Short video');
if (hidden('youtube', 'shorts')) check(!shortVideo('youtube'), 'YouTube: Shorts are hidden but still have time');
if (hidden('instagram', 'reels')) check(!shortVideo('instagram'), 'Instagram: Reels are hidden but still have time');
if (hidden('x', 'foryou')) check(d.platformById('x')!.chosen < 0.5, 'X: For you is hidden but most time was chosen for you');
for (const r of d.SITE_RULES) {
  const days = d.WEEK_DAYS.map((day) => day.filter((s) => s.site === r.domain));
  const madeBefore = Date.parse(r.since + ' 2026') <= Date.parse('7 Dec 2026');
  if (r.kind === 'block') {
    check(days.flat().length === 0 && d.TODAY_SPANS.every((s) => s.site !== r.domain), `${r.domain} is always blocked but has time`);
    check(!d.SESSIONS.some((s) => d.platformById(s.platform)!.host === r.domain), `${r.domain} is always blocked but has sessions`);
  }
  if (r.kind === 'schedule' && madeBefore) {
    const [from, to] = [r.from!, r.to!].map((x) => { const [h = 0, m = 0] = x.split(':').map(Number); return (h - 4) * 60 + m; });
    days.slice(0, 5).forEach((spans, i) =>
      spans.forEach((s) => check(s.end <= from! || s.start >= to!, `${r.domain} is blocked ${r.from}–${r.to} on weekdays but has time on ${d.DAYS[i]} at ${d.clockOf(s.start)}`)),
    );
  }
  if (r.kind === 'limit' && madeBefore) days.forEach((spans, i) => check(sum(spans.map(len)) <= r.minutes!, `${r.domain} is limited to ${r.minutes} min but had more on ${d.DAYS[i]}`));
  if (r.kind === 'limit') check(r.usedToday === sum(d.TODAY_SPANS.filter((s) => s.site === r.domain).map(len)), `${r.domain}: used today differs from today's log`);
}
for (const p of d.PLATFORMS.filter((p) => p.permission === 'needs-permission')) {
  // Paused on Friday 11 Dec: nothing from that day on.
  const after = [...d.WEEK_DAYS.slice(4), d.TODAY_SPANS].flat().filter((s) => s.site === p.host);
  check(after.length === 0, `${p.name} is paused since 11 Dec but has time after it`);
}

// Today and the first week.
check(sum(d.TODAY.byPlatform.map(([, m]) => m)) === d.TODAY.feedMinutes, 'Today: feeds by platform do not add up');
check(d.GOALS.find((g) => g.id === 'focus')!.current === d.summarise(d.TODAY_SPANS).focusBlocks, 'Goals: focus blocks today differ from Today');
check(d.GOALS.find((g) => g.id === 'tiktok-daily')!.current === d.TODAY.byPlatform.find(([p]) => p === 'tiktok')?.[1], 'Goals: TikTok today differs from Today');
check(d.FIRST_WEEK.day === d.FIRST_WEEK_DAYS.length, 'First week: the day number is not the number of days recorded');
check(d.FIRST_WEEK_DAYS[d.FIRST_WEEK.day - 1] === d.TODAY_SPANS, 'First week: day 3 is not today');
const firstFeedMinutes = sum(d.FIRST_WEEK_DAYS.flat().filter((s) => s.posts !== undefined).map(len));
check(d.FIRST_WEEK.feedMinutes === firstFeedMinutes, 'First week: feed minutes are not the first three days');
const unlocks = Object.fromEntries(d.FIRST_WEEK_ARC.map((a) => [a.title, a.day]));
check(unlocks['First feed insight']! > d.FIRST_WEEK.day, 'First week: the feed insight arc day has passed, the screens hide it');

// The week readout, the four-week table, the trend and the notifications agree, per scope.
for (const [scope, w] of [['browser', d.DAYWEEK], ['mac', d.MAC_DAYWEEK]] as const) {
  check(w.trend.length === d.TREND_LABELS.length, `${scope}: trend and its labels differ in length`);
  check(w.trend.at(-1) === w.active && w.trend.at(-2) === w.lastActive, `${scope}: the trend does not end with last week and this week`);
  check(w.trend[0] === w.firstWeek.active, `${scope}: the four-week table's first week differs from the trend`);
  check(w.switchesPerHour === Math.round(sum(w.switchesByDay) / 7), `${scope}: switches per hour is not the mean of the days`);
  const n = d.notificationsFor(scope);
  check(n.weekly.body.includes(`${pct(w.active)} active, ${w.focusBlocks} focus blocks`), `${scope}: the Sunday notification differs from Week`);
  check(n.weekly.body.includes(d.SCOPE_LABEL[scope]) && n.evening.body.includes(d.SCOPE_LABEL[scope]), `${scope}: a notification does not say its scope`);
  const today = d.summarise(scope === 'mac' ? d.MAC_TODAY_SPANS : d.TODAY_SPANS);
  check(n.evening.body.includes(`${pct(today.active)} active, ${today.focusBlocks} focus blocks`), `${scope}: the evening notification differs from Today`);
  if (n.goal.body.includes('reached 40%')) check(w.active >= 0.4, `${scope}: the goal-met notification is not true`);
}
check(d.MAC_DAYWEEK.switchesByDay.join() !== d.DAYWEEK.switchesByDay.join(), 'Mac: the switches sparkline is the browser one');
check(sum(d.DESKTOP_APPS.map((a) => a.minutes)) === d.MAC_DAYWEEK.attended - d.DAYWEEK.attended, 'Mac: app minutes do not add up to the Mac week less Chrome');
check(d.MAC_TODAY.browser + d.MAC_TODAY.apps === d.MAC_TODAY.total, 'Mac: Chrome plus apps is not the day');

// Before-and-after figures are never said as a cause.
for (const e of d.FOCUS_EFFECTS) check(!/\b(since|because|thanks to|led to|caused)\b/i.test(e.sentence), `Effect says a cause: "${e.sentence}"`);

// No claim about more weeks than there is data for, in any source file.
const weeksOfData = d.TREND_LABELS.length;
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));
const WORDS: Record<string, number> = { five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 };
for (const file of files(fileURLToPath(new URL('../src', import.meta.url))).filter((f) => /\.tsx?$/.test(f))) {
  const text = readFileSync(file, 'utf8');
  for (const m of text.matchAll(/\b(\d+|five|six|seven|eight|nine|ten|twelve) weeks\b|\bweek in (\w+)\b|\blast (\d+) weeks\b/gi)) {
    const word = (m[1] ?? m[2] ?? m[3] ?? '').toLowerCase();
    const n = Number(word) || WORDS[word] || 0;
    check(n <= weeksOfData, `${file.split('/src/')[1]}: "${m[0]}" claims more weeks than the ${weeksOfData} recorded`);
  }
}

if (failures.length) {
  console.error(`${failures.length} contradiction${failures.length === 1 ? '' : 's'}:\n` + failures.map((f) => '  ✗ ' + f).join('\n'));
  process.exit(1);
}
console.log('Data agrees: every screen tells the same story.');
