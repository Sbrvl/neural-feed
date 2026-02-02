// Fails when two screens would contradict each other. Every figure comes from the one event log in
// src/data.ts; this checks the derived figures against that log and against each other.
// Run: node scripts/check-data.ts (Node 22.18 or later strips the types).

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as d from '../src/data.ts';
import { minutes } from '../src/format.ts';

const failures: string[] = [];
const check = (ok: boolean, what: string) => {
  if (!ok) failures.push(what);
};
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const len = (s: d.Span) => s.end - s.start;
/** Figures use non-breaking spaces; checks read them as plain spaces. */
const sp = (s: string) => s.replace(/\u00a0/g, ' ');
const pct = (x: number) => Math.round(x * 100) + '%';
const minutesOn = (days: d.Span[][], site: string) => sum(days.flat().filter((s) => s.site === site).map(len));

// Focus blocks on a site never add up to more than the site's time.
for (const [scope, days] of [['Chrome', d.WEEK_DAYS], ['Mac', d.MAC_WEEK_DAYS]] as const) {
  const focus = new Map<string, number>();
  for (const day of days)
    for (const f of d.summarise(day).focus)
      for (const s of day.filter((x) => x.mode === f.mode && x.start >= f.start && x.end <= f.end)) focus.set(s.site, (focus.get(s.site) ?? 0) + len(s));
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
check(sp(d.WEEK.sentence).startsWith(`${change} min`), `Feeds hero says "${d.WEEK.sentence}", the change is ${change} min`);
check(d.WEEK.longestSession === Math.max(...d.DAILY.longestSession), 'Feeds: longest session differs from the daily longest');
check(d.WEEK.afterBedtime === sum(d.DAILY.afterBedtime), 'Feeds: after-bedtime days do not add up');
check(d.GOALS.find((g) => g.id === 'bedtime')!.current === d.WEEK.afterBedtime, 'Goals: after bedtime differs from the week');
// The suggested goal is never one you already have, as a goal or a limit, and quotes the log.
check(!d.GOALS.some((g) => g.label === d.SUGGESTED_GOAL.label) && !d.SITE_RULES.some((r) => r.domain === d.SUGGESTED_GOAL.site), `The suggested goal (${d.SUGGESTED_GOAL.label}) already exists`);
check(d.SUGGESTED_GOAL.perDay === Math.round(minutesOn(d.WEEK_DAYS, d.SUGGESTED_GOAL.site) / 7) && d.SUGGESTED_GOAL.cap < d.SUGGESTED_GOAL.perDay, 'The suggested goal quotes another daily average');
// After bedtime means feed time after bedtime, everywhere it is counted.
const lateFeed = (days: d.Span[][]) => sum(days.flat().filter((s) => s.posts !== undefined).map((s) => Math.max(0, s.end - Math.max(s.start, 19 * 60))));
check(d.WEEK.afterBedtime === lateFeed(d.WEEK_DAYS), 'Week: after bedtime is not feed time after bedtime');
check(d.THIS_WEEK.afterBedtime === lateFeed(d.CURRENT_WEEK_DAYS) && d.MAC_THIS_WEEK.afterBedtime === lateFeed(d.MAC_CURRENT_WEEK_DAYS), 'This week: after bedtime is not feed time after bedtime');
check(d.FIRST_WEEK.afterBedtime === lateFeed(d.FIRST_WEEK_DAYS) && d.TODAY.afterBedtime === lateFeed([d.TODAY_SPANS]), 'First week or Today: after bedtime is not feed time after bedtime');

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
// This week so far obeys every rule, all of them set by 14 Dec.
for (const r of d.SITE_RULES) {
  d.CURRENT_WEEK_DAYS.forEach((day, i) => {
    const spans = day.filter((s) => s.site === r.domain);
    if (r.kind === 'block') check(spans.length === 0, `${r.domain} is always blocked but has time this week`);
    if (r.kind === 'limit') check(sum(spans.map(len)) <= r.minutes!, `${r.domain} is limited to ${r.minutes} min but had more on ${d.DAYS[i]} this week`);
    if (r.kind === 'schedule' && i < 5) {
      const [from, to] = [r.from!, r.to!].map((x) => { const [h = 0, m = 0] = x.split(':').map(Number); return (h - 4) * 60 + m; });
      spans.forEach((s) => check(s.end <= from! || s.start >= to!, `${r.domain} is blocked ${r.from}–${r.to} on weekdays but has time on ${d.DAYS[i]} this week`));
    }
  });
}
check(d.CURRENT_WEEK_DAYS.at(-1) === d.TODAY_SPANS, 'This week: Saturday is not today');
check(d.MAC_CURRENT_WEEK_DAYS.at(-1) === d.MAC_TODAY_SPANS, 'This week on the Mac: Saturday is not today');

for (const p of d.PLATFORMS.filter((p) => p.permission === 'needs-permission')) {
  // Paused on Friday 11 Dec: nothing from that day on.
  const after = [...d.WEEK_DAYS.slice(4), d.TODAY_SPANS].flat().filter((s) => s.site === p.host);
  check(after.length === 0, `${p.name} is paused since 11 Dec but has time after it`);
}

// Today and the first week.
check(sum(d.TODAY.byPlatform.map(([, m]) => m)) === d.TODAY.feedMinutes, 'Today: feeds by platform do not add up');
check(d.GOALS.find((g) => g.id === 'focus')!.current === d.summarise(d.TODAY_SPANS).focusBlocks, 'Goals: focus blocks today differ from Today');
// A goal never covers a site that has a limit: the limit's warning step is that goal.
for (const r of d.SITE_RULES.filter((x) => x.kind === 'limit')) {
  const name = d.PLATFORMS.find((p) => p.host === r.domain)?.name ?? r.domain;
  check(!d.GOALS.some((g) => g.label === name || g.label === r.domain), `${r.domain} has both a goal and a limit`);
  check(r.warnAt === undefined || r.warnAt < r.minutes!, `${r.domain}: the warning step is not before the limit`);
}
for (const [id, nudge] of Object.entries(d.SCROLL_NUDGES)) {
  const visit = d.TODAY_SPANS.find((s) => s.site === nudge.site && s.start + d.SCROLL_NUDGE_AFTER === nudge.at);
  check(!!visit && visit.end >= nudge.at && nudge.at <= d.TODAY_NOW, `The ${id} scroll nudge is not ${d.SCROLL_NUDGE_AFTER} min into a visit from today`);
}
check(d.GOAL_NUDGE.at >= 19 * 60 && d.WEEK_DAYS[d.GOAL_NUDGE.day]!.some((s) => s.site === d.GOAL_NUDGE.site && s.start <= d.GOAL_NUDGE.at && s.end >= d.GOAL_NUDGE.at), 'The goal nudge sample is not during a feed visit after bedtime');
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
  // Sent today, so "this week" is the week in progress.
  if (n.goal.body.includes('reached 40% this week')) check((scope === 'mac' ? d.MAC_THIS_WEEK : d.THIS_WEEK).active >= 0.4, `${scope}: the goal-met notification is not true`);
}
check(d.MAC_DAYWEEK.switchesByDay.join() !== d.DAYWEEK.switchesByDay.join(), 'Mac: the switches sparkline is the browser one');
// The Mac's past weeks are its own: no week-before or earlier figure may be Chrome's copied over.
for (const k of ['lastActive', 'lastFocusBlocks', 'lastSwitchesPerHour', 'lastAttended'] as const) check(d.MAC_DAYWEEK[k] !== d.DAYWEEK[k], `Mac: ${k} is Chrome's figure`);
check(d.MAC_DAYWEEK.trend.slice(0, -1).every((v, i) => v !== d.DAYWEEK.trend[i]), "Mac: the trend's earlier weeks are Chrome's");
for (const k of ['active', 'focusBlocks', 'switchesPerHour'] as const) check(d.MAC_DAYWEEK.firstWeek[k] !== d.DAYWEEK.firstWeek[k], `Mac: first week ${k} is Chrome's figure`);
for (const k of ['lastActive', 'lastFocusBlocks', 'lastSwitchesPerHour'] as const) check(d.MAC_THIS_WEEK[k] !== d.THIS_WEEK[k], `Mac: this week's ${k} is Chrome's figure`);
check(sum(d.DESKTOP_APPS.map((a) => a.minutes)) === d.MAC_DAYWEEK.attended - d.DAYWEEK.attended, 'Mac: app minutes do not add up to the Mac week less Chrome');
check(d.MAC_TODAY.browser + d.MAC_TODAY.apps === d.MAC_TODAY.total, 'Mac: Chrome plus apps is not the day');

// Focus blocks and stretches, recomputed here from the merged timeline the core builds: neighbouring
// spans in the same mode join, across sites and apps, when under 60 s apart (a gap of 0 in whole minutes).
const ACTIVE = new Set(d.MODES.filter((m) => m.active).map((m) => m.id));
const merge = (spans: d.Span[]) => {
  const out: { start: number; end: number; mode: d.Mode; sites: string[] }[] = [];
  for (const s of [...spans].sort((a, b) => a.start - b.start)) {
    const last = out.at(-1);
    if (last && last.mode === s.mode && s.start === last.end) { last.end = s.end; if (!last.sites.includes(s.site)) last.sites.push(s.site); }
    else out.push({ start: s.start, end: s.end, mode: s.mode, sites: [s.site] });
  }
  return out;
};
const blocksOf = (spans: d.Span[]) => merge(spans).filter((s) => ACTIVE.has(s.mode) && s.end - s.start >= 25);
const place = (sites: string[]) => sites.map((s) => (s.includes('.') ? 'on ' : 'in ') + s).join(' and ');
for (const [scope, days, w, today] of [['browser', d.WEEK_DAYS, d.DAYWEEK, d.TODAY_SPANS], ['mac', d.MAC_WEEK_DAYS, d.MAC_DAYWEEK, d.MAC_TODAY_SPANS]] as const) {
  days.forEach((day, i) => check(d.summarise(day).focusBlocks === blocksOf(day).length, `${scope}: ${d.DAYS[i]} shows ${d.summarise(day).focusBlocks} focus blocks, the merged timeline has ${blocksOf(day).length}`));
  check(w.focusBlocks === sum(days.map((x) => blocksOf(x).length)), `${scope}: Week shows ${w.focusBlocks} focus blocks, the merged timeline has ${sum(days.map((x) => blocksOf(x).length))}`);
  check(w.longestFocus === Math.max(...days.flatMap((x) => blocksOf(x).map(len))), `${scope}: the week's longest focus block differs from the merged timeline`);
  const blocks = blocksOf(today);
  const longest = merge(today).sort((a, b) => len(b) - len(a))[0]!;
  const s = d.summarise(today);
  // The Focus tile's total is the blocks' own length, never active time: short active stretches stay out.
  check(s.focusMinutes === sum(blocks.map(len)), `${scope}: Today's time in focus blocks is ${s.focusMinutes} min, the blocks add up to ${sum(blocks.map(len))}`);
  check(w.focusMinutes === sum(days.flatMap((x) => blocksOf(x).map(len))), `${scope}: the week's time in focus blocks is not the sum of its blocks`);
  check(s.focusBlocks === blocks.length, `${scope}: Today shows ${s.focusBlocks} focus blocks, the merged timeline has ${blocks.length}`);
  check(len(s.longest!) === len(longest) && d.placeOf(s.longest!) === place(longest.sites), `${scope}: Today's longest stretch differs from the merged timeline (${len(longest)} min ${place(longest.sites)})`);
  const n = d.notificationsFor(scope);
  const top = blocks.sort((a, b) => len(b) - len(a))[0]!;
  check(n.evening.body.includes(`longest ${minutes(len(top))} ${place(top.sites)}`), `${scope}: the evening notification's longest block is not ${len(top)} min ${place(top.sites)}`);
  // "Focus timer ended": the time is the end of the run, and every "N on site" is that site's minutes in the run.
  const run = d.TIMER_RUN[scope];
  check(n.focusEnd.time === d.clockOf(run.start + run.length), `${scope}: the timer notification's time is not the end of the run`);
  const inRun = (site: string) => sum(today.filter((x) => x.site === site).map((x) => Math.max(0, Math.min(x.end, run.start + run.length) - Math.max(x.start, run.start))));
  const quoted = [...sp(n.focusEnd.body).matchAll(/(\d+) (?:min [a-z ]+ )?(?:in|on) ([\w.]+?)(?=[,.]\s|\.$|,|$)/g)].map((m) => [Number(m[1]), m[2]!] as const);
  check(quoted.length > 0, `${scope}: the timer notification names no site`);
  for (const [m, site] of quoted) check(inRun(site) === m, `${scope}: the timer notification says ${m} min on ${site}, the log has ${inRun(site)}`);
  check(sum(quoted.map(([m]) => m)) === run.length || quoted.length === 1, `${scope}: the timer notification's minutes do not add up to the run`);
}

for (const [scope, w] of [['browser', d.THIS_WEEK], ['mac', d.MAC_THIS_WEEK]] as const)
  check(w.focusBlocks === sum(w.days.map((x) => blocksOf(x).length)), `${scope}: this week's focus blocks differ from the merged timeline`);

// The Week sentence names the day the focus-blocks columns peak.
for (const [scope, w, days] of [['browser', d.DAYWEEK, d.WEEK_DAYS], ['mac', d.MAC_DAYWEEK, d.MAC_WEEK_DAYS]] as const) {
  const counts = days.map((x) => blocksOf(x).length);
  check(counts[w.bestDay] === Math.max(...counts), `${scope}: the Week sentence names a day that is not the tallest focus-blocks column`);
  check(sp(w.sentence).includes(`${counts[w.bestDay]} blocks`), `${scope}: the Week sentence's block count is not the column's`);
}
// Every week has its own log: no day's row appears on two different dates, on the web or the Mac.
const dated: [string, d.Span[]][] = [
  ...d.WEEK_DAYS.map((x, i) => [`${d.DAYS[i]} 7 Dec week`, x] as [string, d.Span[]]),
  ...d.CURRENT_WEEK_DAYS.map((x, i) => [`${d.DAYS[i]} 14 Dec week`, x] as [string, d.Span[]]),
  ...d.FIRST_WEEK_DAYS.map((x, i) => [`${d.DAYS[i + d.FIRST_WEEK_OFFSET]} 14 Dec week`, x] as [string, d.Span[]]),
];
const macDated: [string, d.Span[]][] = [
  ...d.MAC_WEEK_DAYS.map((x, i) => [`${d.DAYS[i]} 7 Dec week`, x] as [string, d.Span[]]),
  ...d.MAC_CURRENT_WEEK_DAYS.map((x, i) => [`${d.DAYS[i]} 14 Dec week`, x] as [string, d.Span[]]),
];
for (const [scope, rows] of [['browser', dated], ['mac', macDated]] as const) {
  const seen = new Map<string, string>();
  for (const [date, day] of rows) {
    if (!day.length) continue;
    const key = JSON.stringify(day.map((s) => [s.start, s.end, s.mode, s.site]));
    const other = seen.get(key);
    check(!other || other === date, `${scope}: ${date} repeats the log of ${other}`);
    seen.set(key, date);
  }
}
// ...and no two weeks' "most focus" sentences quote the same day figures.
const mostFocus = (s: string) => sp(s).match(/(\d+) blocks, ([^.]+)\./)?.slice(1).join(' ');
const firstDaily = d.FIRST_WEEK_DAYS.map(d.summarise);
const firstBest = d.busiestDay(firstDaily);
const firstPhrase = sp(`${firstDaily[firstBest]!.focusBlocks} ${minutes(firstDaily[firstBest]!.focusMinutes)}`);
const thisDaily = d.THIS_WEEK.daily;
const thisBest = d.busiestDay(thisDaily);
check(firstBest + d.FIRST_WEEK_OFFSET === thisBest || firstPhrase !== mostFocus(d.THIS_WEEK.sentence), 'First week and this week quote the same most-focus day on different dates');
for (const [a, b] of [[d.DAYWEEK.sentence, d.THIS_WEEK.sentence], [d.MAC_DAYWEEK.sentence, d.MAC_THIS_WEEK.sentence], [d.DAYWEEK.sentence, 'x ' + firstPhrase.replace(' ', ' blocks, ') + '.']])
  check(mostFocus(a) !== mostFocus(b), `Two weeks quote the same most-focus day: "${mostFocus(a)}"`);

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

// Feeds and Sites show last week: the week shown is "that week", its comparison "the week before", never "this week".
for (const page of ['screens/Feeds.tsx', 'screens/Sites.tsx']) {
  const text = readFileSync(fileURLToPath(new URL('../src/' + page, import.meta.url)), 'utf8');
  for (const m of text.matchAll(/this week|than last week|with last week/gi)) check(false, `${page} shows last week but says "${m[0]}"`);
}
check(!/this week|than last week/i.test(d.WEEK.sentence + d.SUGGESTED_GOAL.why + d.PLATFORMS.map((p) => p.insight.detail + p.detailSentence).join(' ')), 'A last-week sentence says "this week" or "than last week"');

// Durations and counts never break across lines: a number and its unit are joined by a non-breaking space.
for (const file of files(fileURLToPath(new URL('../src', import.meta.url))).filter((f) => /\.tsx?$/.test(f))) {
  const text = readFileSync(file, 'utf8');
  for (const m of text.matchAll(/(?:\d|\}) (?:h|min|s|blocks?|pts?|sessions?|posts?|sites?|switches|times|minutes|hours|days|weeks|feeds|creators|visits|seconds)(?![\w-])/g))
    check(false, `${file.split('/src/')[1]}: "${m[0]}" needs a non-breaking space`);
}

// Format shares total 100% in both weeks, as shown (largest-remainder rounding).
for (const col of [1, 2] as const) check(sum(d.FORMATS.map((r) => Math.round(r[col] * 100))) === 100, `Formats: column ${col} does not total 100%`);
check(d.wholePercents([1, 1, 1]).reduce((a, b) => a + b * 100, 0) === 100 && d.wholePercents([0.333, 0.333, 0.334]).every((v) => v > 0), 'wholePercents: thirds do not total 100%');

// Modes: the active modes' deltas, as shown, add up to the hero's change in points.
{
  const now = d.modePercents(d.DAYWEEK.modes), before = d.modePercents(d.LAST_WEEK_MODES);
  const shown = (v: number) => Math.round(v * 100);
  const sumActive = d.MODES.filter((m) => m.active).reduce((a, m) => a + shown(now[m.id]) - shown(before[m.id]), 0);
  check(sumActive === shown(d.DAYWEEK.active) - shown(d.DAYWEEK.lastActive), `Modes: active deltas total ${sumActive} pts, the hero says ${shown(d.DAYWEEK.active) - shown(d.DAYWEEK.lastActive)}`);
  check(Object.values(now).reduce((a, v) => a + shown(v), 0) === 100, 'Modes: shares do not total 100%');
}

if (failures.length) {
  console.error(`${failures.length} contradiction${failures.length === 1 ? '' : 's'}:\n` + failures.map((f) => '  ✗ ' + f).join('\n'));
  process.exit(1);
}
console.log('Data agrees: every screen tells the same story.');

