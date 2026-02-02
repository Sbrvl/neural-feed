import { href } from '../router';
import { Mark } from '../icons';

const GROUPS: { title: string; items: [string, string, string][] }[] = [
  {
    title: 'Dashboard',
    items: [
      ['/today', 'Today', 'Active share and the day as a strip of modes'],
      ['/week', 'Week', 'The readout: five numbers, day by day, feeds, sites'],
      ['/week/modes', 'Week · Modes', 'Drill-down'],
      ['/week/focus', 'Week · Focus blocks', 'Drill-down'],
      ['/week/topics', 'Week · Topics', 'Drill-down'],
      ['/sites', 'Sites', 'Top domains by category and mode, with exclude'],
      ['/feeds', 'Feeds', 'Six platforms: chosen for you, insight cards, permissions'],
      ['/feeds/linkedin', 'Feeds · LinkedIn', 'Per-platform detail'],
      ['/feeds/hours', 'Feeds · Hours', 'Drill-down'],
      ['/feeds/sessions', 'Feeds · Sessions', 'Drill-down'],
      ['/feeds/creators', 'Feeds · Creators', 'Drill-down'],
      ['/feeds/formats', 'Feeds · Formats', 'Drill-down'],
      ['/focus', 'Limits', 'Site rules, hidden features and suggestions, the focus timer, before and after'],
      ['/settings', 'Settings', 'Scope, companion, goals, notifications, reminders, privacy'],
    ],
  },
  {
    title: 'States',
    items: [
      ['/today?state=first-week', 'Today · first week', 'The first-week arc: what arrives on which day'],
      ['/week?state=first-week', 'Week · first week', 'Totals only, comparisons start next week'],
      ['/week?state=four-weeks', 'Week · four weeks in', 'Then and now'],
      ['/week?state=empty', 'Empty', 'Recording, first readout minutes away'],
      ['/week?state=loading', 'Loading', 'Skeleton in the shape of the week'],
      ['/week?state=error', 'Error', 'Banner over the last copy that could be read'],
    ],
  },
  {
    title: 'Mac app (D44)',
    items: [
      ['/mac/today', 'Window · Today', 'The shared views in the app window, translucent sidebar'],
      ['/mac/focus', 'Window · Limits', 'Apps hidden during the focus timer, then site rules'],
      ['/mac/menubar', 'Menu bar panel', 'The ring, today, focus and pause from the menu bar'],
      ['/mac/notifications', 'Native notifications', 'Sent by NeuralFeed, even with Chrome closed'],
      ['/mac/icon', 'App icon', 'Concept on the macOS grid, light and dark, sizes, Dock'],
      ['/mac/welcome/1', 'First run', 'Three steps: welcome and Chrome, what to record, what to be told'],
    ],
  },
  {
    title: 'Elsewhere',
    items: [
      ['/popup', 'Popup', 'The living toolbar icon and four popup states'],
      ['/onboarding/1', 'Onboarding', 'Three screens'],
      ['/nudge', 'Nudges', 'In-page card and system notification'],
      ['/notifications', 'Notifications and reminders', 'Evening wrap-up, Sunday readout, reminders, copy rules'],
      ['/block', 'Block page', 'Site rule and feature block, with the breathing pause'],
      ['/share', 'Share card', '1200 × 630 and 1080 × 1350'],
      ['/system', 'Components', 'Every component and its states'],
    ],
  },
];

export function IndexBoard() {
  return (
    <div className="board index">
      <header className="index-head">
        <Mark size={28} />
        <div>
          <h1 className="board-title">NeuralFeed 3</h1>
          <p className="page-sub">Design prototype. Demo data: week 50, 7 to 13 December 2026. Press 1 to 6 to switch dashboard views.</p>
        </div>
      </header>
      {GROUPS.map((g) => (
        <section key={g.title} className="index-group" aria-labelledby={'g-' + g.title}>
          <h2 id={'g-' + g.title} className="section-title">
            {g.title}
          </h2>
          <ul className="index-list">
            {g.items.map(([to, label, sub]) => (
              <li key={to}>
                <a href={href(to)} className="index-link">
                  <span className="index-label">{label}</span>
                  <span className="index-sub">{sub}</span>
                  <span className="index-path clock">{to}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
