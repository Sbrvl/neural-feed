# Critique log

Boards: `design/prototype/screenshots/round-N/<screen>-<light|dark>-<1440|390>.png`, captured by
`design/prototype/scripts/screenshots.mjs` with reduced motion so marks are at rest.

## Round 1

Scope changed mid-round to the whole browser day (spec section 14, D33 to D38): Active share and the day strip became the hero, feeds moved to their own view, Sites was added.

- **Week, Today (hero).** Figure and sentence were bottom-aligned against each other, leaving a dead band above the sentence. "47 %" read as two things: the percent sign sat a word-space away at 44%. Fix: top-align both columns on a shared 28px offset; set % tight at 62%.
- **Today (copy).** "43 minutes of create on github.com" is ungrammatical; the eyebrow said 14:32 while the now marker sat at 18:40. Fix: a mode-to-activity map ("creating", "deep reading"); one clock for the whole screen.
- **Mode legend.** Seven items wrapped to 6 + 1 at 1440, so Other dangled alone on a second row. Fix: auto-fit columns so all seven sit on one row.
- **Tiles (390).** "vs last week" ran past the tile edge; labels with the Feeds tag broke mid-phrase. Fix: hide the repeated context on small tiles (the eyebrow already says what the week is compared with) and let labels wrap as a unit.
- **Day columns.** Highlighting Tuesday on Focus blocks implied a judgement with no reason given. Fix: highlight only where the readout names the day (Thursday after bedtime, Thursday longest session).
- **Week strips and day strip (390).** Hour ticks collided ("00:00 04:00"). Fix: 8-hour ticks under 520px.
- **Popup board (390) and charts.** The SVG width fed back into its container and widened the page. Fix: `contain: inline-size` on chart containers.
- **Sites.** Category minutes wrapped onto two lines; the domain cell used flex on a table cell, which broke the row hairline; at 390 the time column was cut off. Fix: nowrap minutes, inner flex wrapper, and at 390 the mode bar moves under the domain and the mode and category columns go.
- **Hours.** The After bedtime label collided with the peak value 65. Fix: label anchored to the right edge of the shaded band.
- **Sessions (390).** Length was clipped. Fix: time folds under the day; time column hidden.
- **Settings.** The native time field rendered "11:00 P" in a 12-hour locale. Fix: a 30-minute select in mono, 24-hour like everything else.
- **Onboarding.** The lock icon shrank to 6px at 390; scope cards' body text was vertically centred, so the two cards' lines didn't align. Fix: `flex: none` on icons and top-aligned card content.
- **Share card (portrait).** A third of the canvas was empty below the stats. Fix: taller day strips (44px rows) so the week fills the frame.
- **Focus drill.** Every row said "Focus block", a tag that carries nothing on a page of focus blocks. Fix: tag hidden there.

## Round 2

- **Week (1440).** Hero now reads top-down in both columns. Left column still ended early, leaving a hole under the delta. Fix: the active minutes against time on screen as a caption, the same pattern as Today.
- **LinkedIn detail.** The sentence repeated the headline figure beside it ("61%" twice). Fix: each platform gets a detail sentence that says what the figure doesn't. The notice said "Read-only" in its title and again in its body; the body now starts at the useful part.
- **Modes drill.** The left panel stretched to the right panel's height and left a block of empty card. Fix: drill grids align to the top.
- **Sites (390).** "Exclude" was cut off at the right edge. Fix: an icon button (with the same accessible name) under 760px, tighter cell padding.
- **Share card (1200 x 630).** "Switches per hour" broke onto two lines, so the three figures sat on different baselines. Fix: labels on one line at 16px.
- **Share card (1080 x 1350).** Stats were small for a phone-sized image. Fix: 56px figures.
- **Loading (dark).** Skeletons were indistinguishable from the card. Fix: shimmer between `--surface-pressed` and `--surface-hover`.
- **Holding up:** popup at 380, onboarding steps, nudges in both themes, settings at 390, empty state.

## Round 3

- **Narrow shell (390, every dashboard screen).** The hidden sidebar's grid column still took a row. That pushed the tab bar down and stretched it (most visible on the error state). Fix: hide the whole sidebar column and give the shell explicit `auto 1fr` rows.
- **Error notice (390).** The "Try again" button sat beside the text and squeezed it into a narrow column. Fix: under 760px the action drops below the text, aligned with it.
- **Today's day strip.** Nothing on the axis said where "now" was; the line had no label. Fix: the current time is labelled on the axis in medium-weight mono, and hour ticks within 36px of it are dropped.
- **Sites (390).** The eye-off icon replaces "Exclude" and keeps its accessible name, so nothing is clipped.
- **LinkedIn detail.** The sentence now adds information: creators and quick skips.
- **Holding up:** topics drill, formats drill (dark), nudges at 390, feeds at 390, index.

## Round 4

Checked: Week dark 1440, Sites dark 390, error 390, share card 1200 x 630 dark. No new issues at the bar we set. Known limits are carried into `system.md` under "Open questions" instead of being patched here.

## Round 5 (the ranked critique, focus tools, logos, retention)

Screens: `screenshots/round-5`, motion with reduced motion off in `screenshots/motion-5`.

- **Settings toggles (1440 and 390).** After the 32px platform marks went in, the compact toggle grid kept its 150px name column, so names floated far from their marks, and at 390 the switch landed in the name column. Fix: one `32px 1fr auto` grid at every width; the switch always sits in column 3.
- **Onboarding 3 (light capture).** The ring sat mid-flight because the capture flag was set in an effect, after the first render. Fix: `isCapture()` reads the URL, so captures always show the end state.
- **Onboarding 3 (motion on, 1650 ms).** When the ring moved to the toolbar it left a 96px hole beside the text. Fix: the slot unmounts with the ring and the card shrinks under its pinned top edge.
- **Block page (motion on).** The breathing circle reads at 1.25 s and 2.5 s; the countdown on "Open for 5 minutes in 4 s" matches the pause. Timing holds.
- **Popup unfurl (motion on, 120 ms).** The clip opens from the icon and the strip is mid-draw: the hand-off from ring to strip is legible. Holds.
- **Scrub (motion on).** Dragging 10:25 to 14:00 recomputes the figure to 78% with the range boxed and the rest dimmed. Holds.
- **Holding up:** Today hero with the strip, Week at 1440 (shorter), Focus, notifications board, empty week with the ghost.

## Round 6

Screens: `screenshots/round-6`.

- **Share poster (1080 x 1350).** Seven 56px day rows pushed the footer line off the bottom. Fix: 46px rows with 14px gaps; the callout on Tuesday's longest block still clears the row above.
- **Week (dark, 390).** The effect line's YouTube mark wraps above its sentence. Left as a known nit: the sentence still reads first.
- **Holding up:** first-week Today (the arc reads as a plan, not a streak), Sites dark with favicons and ellipsis, then-and-now, popup in four states.

## Round 7 (Mac app, D44)

Screens: `screenshots/round-7` (mac-*).

- **Mode ring.** The "now" mark drew from the centre and read as a clock hand at 16, 22 and 56px. Fix: a dot on the ring where the day has reached, outlined in the background colour.
- **Ring track (dark).** `--data-track` vanished on the dark panel, so the ring looked broken. Fix: `--border-strong` as the track in dark.
- **App icon.** A 50px corner radius on the arcs made them look like beans. Fix: 18px.
- **Dock mock.** It stretched to the board width. Fix: `width: max-content`.
- **First run, step 4.** Six platform notes overflowed the 600px window and hid Continue. Fix: notes hidden in first run (they live in Settings), 48px rows, and the body scrolls if it ever has to.
- **Notifications.** At 24px the app icon was a speck. Fix: 32px, as macOS draws it.
- **App focus rows.** The flex gap put double spaces around "·". Fix: the meta text is one span.
- **Holding up:** the window with the translucent sidebar in both themes, the menu bar panel and its three states, and first-run steps 1, 2, 3 and 6.

## Round 8 (final)

Screens: `screenshots/round-8` (web and Mac). Checked: Mac Today and Focus in both themes, the menu bar panel in dark, first-run 4, the share poster, and Settings at 390. No new issues at this bar.

## Round 9 (second independent critique: 12 of 32 screens passed)

Screens: `screenshots/round-9` (web at 1440 and 390, Mac at 1440 and at an 1100px window). Every item from the critique, in its ranked order:

1. **One seed.** Every demo number now comes from `data.ts`, so Today, the popup, Settings, Focus and the Mac read the same values: 5 focus blocks, TikTok 21 min, Instagram 25, feeds 1 h 57 min, and 8 switches an hour under the 30-second rule. The Mac app counts Chrome and apps together (10 h 35 min, 60% active) through a scope provider instead of reusing browser totals. Its notifications quote the Mac totals too. The x.com card now reads 12 to 8 an hour.
2. **Switches** are defined on screen as changes between modes that last at least 30 seconds.
3. **Data colours.** Every categorical fill is now at least 3:1 against both the surface and the paper fill, in both themes. `palette-check.mjs` fails anything under that. Deep read and Watch now differ in lightness. Dark Communicate is a muted teal. The cost: light-mode modes drop to a minimum CIEDE2000 of 12.7 (it was about 21), still above the pass line of 12.
4. **Native Mac.**
   - Settings is its own Command-comma window, with toolbar panes and grouped forms, and is out of the sidebar.
   - A unified toolbar carries the title, the period, the date arrows and Share.
   - The menu bar has an 18pt one-colour template glyph, and the panel has an NSPopover-style material and radius.
   - The Mac copy talks about the Mac.
   - Notification times are in the system face, and none is later than now.
5. **Focus switches** name what they hide ("Hide Shorts"). The "Turn off" header is gone. The focus-timer note is said once for the section, not on every row.
6. **Popup** is at most 559px tall: no goals, a one-line feed legend, and on a feed tab the intention question takes the place of the strip and the feeds.
7. **Today strip** ends one hour after now, with a "→ 04:00" stub. The typical-day ghost is neutral grey and appears only once there is history.
8. **390.**
   - The Feeds tag sits under its label, and the info icon stays with the last word.
   - Reddit's permission badge sits under its text.
   - Focus rule times have their own line, with Edit and Remove behind a 44px More menu.
   - First-week tiles say "From Monday".
   - The YouTube mark is inline with its sentence.
   - Sites rows use the More menu.
9. **Sites by category** is titled "Top 16 sites by category".
10. **Error state.** Cached cards are no longer dimmed. Each carries an "As of 08:12" stamp in its own row.
11. **Copy.** "Focus blocks" means the automatic count and "Focus timer" the one you start. "Of the 94% we could label". The LinkedIn creators line appears once. The reminders are behavioural examples.
12. **Mac at 1240.** The mode legend runs 4 + 3, the hero pads 24px and the strip is 48px. The tiles show above the fold of a 900px screen.

Per-screen items:

- Feeds: "Look closer" fills four equal columns.
- Onboarding 2 and Feeds: the feed description is said once.
- mac-welcome: the dots are centred above the buttons, and Continue is disabled while waiting for Chrome.
- mac-icon: at 16 and 32px it is a two-arc ring with no bars.
- mac-week: "Chosen for you" no longer wraps.
- First-week Today: a mode with no time no longer leaves a sliver or a "0%" legend entry.

**Kept as is:** the trend caption reads "Oct 19 – Dec 13", not "Oct 26 – Dec 13", because eight weeks ending Dec 13 start on Oct 19.

## Round 10 (third independent critique: about 17 of 35 screens passed)

Screens: `design/prototype/screenshots/round-10` (local, 162 shots). The committed set is 38 lossless WebP files in `design/prototype/screenshots/key` (4.4 MB). Every item, in the critique's order:

1. **One record, checked.** Every figure on every screen comes from one event log in `data.ts`: the week's and today's spans, with posts and how each was chosen. Platform totals, creators, formats, hours, sessions, goals, sites, effects and notifications are all derived from it. `scripts/check-data.ts` runs in `npm run build` and fails on any contradiction. It caught the Reddit sessions recorded after the feed was paused on 11 Dec, and a block on a site the person also visited. As a mutation test, adding Reels time, a post-pause Reddit visit and a block on a visited site each fails the check.
2. **Scope labels.** Active share carries "in Chrome" or "whole Mac" on Today, Week, the popup, the menu-bar panel, notifications and the share card. With the Mac app connected (`?mac-connected`), the extension shows the Mac's numbers under the Mac label. The panel splits them in one line: "Chrome 7 h 51 (feeds 1 h 57) · Apps 2 h 44".
3. **No causal claims.** Effects say "36% lower in the 2 weeks after … than in the 2 weeks before", with the date it changed and "Before and after, not proof."
4. **Respectful defaults.** Onboarding preselects no scope. The Mac's first run is three steps, and every switch in it starts off except the Sunday readout; the evening line is shown as a preview only. Chrome is one optional row, and Continue is never blocked.
5. **Focus becomes Limits** everywhere: tab, Mac sidebar, toolbar and Settings links.
6. **Mac native.**
   - SF Pro and SF Mono.
   - Settings in the system accent, with its zoom button disabled.
   - A sidebar that is translucent over the desktop.
   - One day-first date format ("Sat 19 Dec") on both platforms.
   - Limits copy that leads with apps.
   - Glyph tiles for sites without a brand mark.
   - Palette arcs in the icon, and a ring-and-dot mark at 16 and 32 px.
7. **390 px.**
   - The heatmap's quiet hours start at a visible tint, and empty hours are an outline with "None" in the key.
   - The bedtime label stacks when its band is narrow.
   - The error state says "As of 08:12" once, beside the title.
   - The empty state has no ghost chart.
   - The on-screen line and Today's intentions wrap rather than cut off.
8. **First week.** Chosen for you is locked until day 5 on Today and Week, and the first-week hero says something the other tiles don't.
9. **Copy.**
   - The popup timer ends at 18:58.
   - Reminders offer one pair of actions, "Done" and "Snooze 30 min".
   - The share card explains switches as "Changes of activity an hour".
   - Deltas read "1 pt".
   - Topics are sorted with Other last.
   - The Creators figure is a full-width hero.
   - The Settings index stays sticky at 390.
   - The nudge sample is a TikTok feed.
10. **Repo weight.** The design branch was rebuilt without generated screenshots and pushed as `design/v3-clean`; the old head is tagged `backup/design-v3-before-rebuild`. Only `screenshots/key` is tracked.

## Round 11 (fourth independent critique)

Screens: `design/prototype/screenshots/round-11` (local, 168 shots). The committed set is 41 lossless WebP files in `design/prototype/screenshots/key`. Every item, in the critique's order:

1. **Merged timeline.** Spans in one mode with under a minute between them merge into one stretch before counting, so focus blocks, longest stretch, the evening notification and nudges agree. `check:data` recomputes blocks per day independently, and checks notifications and nudges against the log.
2. **"Focus timer ended" is rebuilt from the log**: Mac, "50 min: 40 in Xcode, 10 on figma.com, all creating." at 15:30; Chrome, "50 min creating on figma.com." at 16:10. Moving the timer start in the data fails the check.
3. **The current week is the default.** Week opens on 14 – 20 Dec so far against Monday to Saturday last week; Week 50 figures are labelled "Last week" everywhere, with its readout at `/week/50` (and `/mac/week/50`).
4. **Sites.** The Modes column shows each site's mode split, and the footer adds the rest so the table and the rest make the week's 52 h 38 min exactly.
5. **A goal and a limit on one site.** The goal becomes the limit's warning step ("30 min a day, a nudge at 20"), with a tick on the meter; the check rejects both on one site. The nudge sample is a goal with no limit (after bedtime on youtube.com), from the log.
6. **The Week hero matches its sparkline**, and the sentence names the tallest focus-blocks column.
7. **First week.** "Active share since Thursday", with Monday to Wednesday hatched and labelled "Not installed yet". The pending delta now says "Compared from Monday" rather than "From Monday".
8. **Limits has the focus timer**: 25, 50 or 90 min and Start timer, with a running state and what it blocks.
9. **Copy.** Digits throughout; onboarding no longer promises nudge cards that are off by default; the popup timer summary comes from the same source as Limits; "Switches per hour" everywhere, with the gloss on its own line on the share card.
10. **macOS.** The menu-bar glyph is 8 solid segments round a centre dot, so it can't pass for a spinner. Switches are system blue in the first run and in Settings.
11. **390 px.**
    - Today keeps the grey typical-day key and drops only the drag hint.
    - Week strips keep the 08:00 tick.
    - Feeds Sessions stacks "N% chosen for you · intention" under each feed.
    - Last week's readout and the error state no longer scroll sideways: single columns use `minmax(0, 1fr)`, and deltas wrap before their context.
12. **Polish.**
    - Never tracked puts each note under its name, so "Banking and payments" is never cut.
    - First-week arc steps align to the top, so Day 2 lines up.
    - Creators is one full-width panel.
    - Every feed insight card leads with "N% chosen for you", worked out from the log, then one fact about that feed, with posts and sessions in the foot.

## Round 12 (fifth independent critique: 7 screens failed, all on data or wording)

Screens: `design/prototype/screenshots/round-12` (local, 168 shots). The committed set is 42 lossless WebP files in `design/prototype/screenshots/key`. Every fix that could be a `check:data` rule is one. In the critique's order:

1. **Focus total.** The Focus tile sums the blocks, never active time; on the Mac today that is 6 h 15 min in blocks against 6 h 19 min active (the 4-minute Notion stretch is no block). When every active stretch is a block, Today names the longest instead. *Rule:* time in focus blocks equals the blocks' length, for each day and week.
2. **No recycled weeks.** This week's Monday to Friday are generated with a fixed seed in the habits of last week's days, under the rules that held; the first week is this week's Thursday, Friday and today. *Rule:* fails when a day's row appears on two dates (web or Mac) or two weeks quote the same most-focus day. Mutation test: restoring the old first week fails three checks.
3. **Goals.** The suggestion is never a goal or limit you have: now "Keep YouTube under 40 min a day". After bedtime means feed time after bedtime everywhere (tile, goal, nudge, Settings); this week, the first week and Today had counted all screen time. *Rules:* both.
4. **Sparklines.** The week trend is a line with no fill, both ends labelled; bars start at zero.
5. **Period words.** Past-week pages say "that week" and "the week before". *Rule:* no "this week" in Feeds or Sites, or in last-week sentences.
6. **First-week tiles** say "Comparisons start Monday".
7. **Non-breaking spaces** in every duration and count. *Rule:* a plain space before a unit in the source fails.
8. **One strip scale.** A day in progress ends an hour past now or half an hour past bedtime, whichever is later, on every screen; Today shows the 23:00 bedtime line and names it in the key.
9. **Mac.** One accent app-wide (the system accent); app rules are switches; step 2's Continue is disabled until something that records is on, and says why.
10. **LinkedIn** keeps the neutral Social glyph everywhere; the exception is documented in system.md, Logos.
11. **Modes and Topics** deltas use the triangle.
12. **Reddit's switches** are disabled while it has no access, with a "Needs access" badge (now the phrase in Feeds too).
13. **The error state** keeps the normal column width (992 px at 1440).
14. **Small Mac icon.** 16 and 32 px drop the shadow, fill more of the canvas with a hairline edge, and draw a heavier ring round one dot.
15. **Today's Focus tile** (see 1).

Also: in Day by hour, empty hours after bedtime are filled cells in the chart's band tint; reminders wrap at 390; no axis labels overlap on any 390 route (checked on 15 routes).

## Round 13 (sixth independent critique: 4 screens failed, plus ranked extras)

Screens: `design/prototype/screenshots/round-13` (local). The committed set is 46 lossless WebP files in `design/prototype/screenshots/key` (the 42 re-shot, plus Sites and Then and now at 390, the dark menu bar panel and the portrait share card).

**Fails**

1. **Menu bar panel.** 16 px inside on both sides in every state and theme, measured: nothing in any of the three panels comes nearer the edge than 16 px (menu rows highlight 8 px in, their text sits at 16). The one-line split had pushed past the edge; the panel now has a `minmax(0, 1fr)` column. Every `#/mac` board takes the Mac layer, so Start timer is system blue in the focus and paused panels too.
2. **Hours.** The peak reads "132 min" and a dashed 60 min line gives the bars a scale.
3. **Sessions at 390** are stacked rows: feed and length, then chosen for you and the intention, then the day and time.
4. **Sites at 390.** The bar under each domain is scaled to its time against the longest site and coloured by mode mix. On wide screens the fixed-width column is headed "Mode mix", beside its own Time column.

**The 390 check.** `scripts/screenshots.mjs` now checks every 390 px screen after its shot: the page scrolling sideways, a box past the viewport, a strip that scrolls sideways, and text wider than its box. It lists what it finds and exits 1. Its first run found the first-week "Comparisons start Monday" spilling out of four tiles (now wraps), and Settings' section links scrolling off the edge (now wrap onto two lines); Then and now is stacked, one measure per row with each week labelled. The final run: nothing overflows.

**Ranked extras**

- **Light palette.** Watch is a violet (#5f279e), not a near-black hole; Other is a neutral grey (#595854), not a red-brown beside Scroll. `palette-check` still passes: 3:1 on the surface and paper fill, minimum CIEDE2000 12.7 in all four visions.
- **Mac past weeks** are the Mac's own, derived from Chrome's by this week's difference. *Rule:* `check:data` fails if any Mac week-before, trend or first-week figure equals Chrome's.
- **Merged focus block** (Xcode then figma.com) is badged once, on its latest row: "Focus block · 1 h 55 min". Badges come from the merged timeline, so there are as many as the tile counts.
- **Tile footer.** One convention on web and Mac: the change under the figure with what it compares with on its own line, then the days or a note at the foot. This week's tiles use deltas ("vs Mon to Sat last week") instead of grey notes.
- **Tile titles.** All four Week tiles link to a drill-down (Switches per hour to Focus blocks, which gains a Switches tile). Inside the Mac window those links stay in the window.
- **Formats** round by largest remainder; both weeks total 100%. *Rule:* `check:data` fails otherwise.
- **Limits track** names its ticks, Nudge and Limit.
- **Today's key** reads "Grey: typical day · Dotted: bedtime 23:00"; what the grey is and how to drag out a stretch sit behind the info button. At the Mac's 1100 px window the key is now one line, not two columns.
- **Block page** says "Your choice in 5 s", then "Your choice."; the board shows the pause and the open state.
- **Share card.** The longest block has an outlined key beside its label, not a leader line through four rows.
- **Mac sidebar** shows the menu bar glyph (solid segments and a dot), not a thin ring that read as a spinner.
- **Mac icon at 16 px** is the feed mark alone on whole pixels; 32 px keeps the simplified ring.

## Round 14

The independent round-13 critique passed every screen but the error state. Final round:

1. Error state: the banner and the content name the same week. The cached copy under "This week couldn't be read" is now this week so far (Week 51), badged "As of 08:12".
2. Day strips run 08:00 to 04:00 to scale on Today, the popup, the menu bar and onboarding. The "→ 04:00" stub is gone; hours still to come are drawn as future.
3. Strip ticks start at 08:00 and step four hours (08/12/16/20/00/04), eight only under 240 px. They were placed from 04:00 and came out 08/12/20.
4. Modes: shares are whole percents by largest remainder in two levels (active modes share out the hero's active percent, the rest share out everything else), so the active deltas add up to the hero's +10 pts. check:data fails if they ever disagree.
5. Mac pop-up buttons read as NSPopUpButton: raised button, accent cap with the up-and-down chevron.
6. Sites: one bar encoding at every width. Length is the site's time on one scale, colour the mode mix; the column reads "Time by mode".
7. Creators hero figure labelled "Share of feed time". Hours: an empty hour is the flat track and its "None" swatch the same cell, not an outlined box; empty hours after bedtime are hatched.
8. Mac welcome: "Apps, and sites with the Chrome extension, sorted into modes ...".

Shots of the affected screens are in `screenshots/round-14` (local, ignored by git); 18 key WebPs changed. Local checks (CI is blocked by billing): tsc clean, check:data "Data agrees", palette-check "All checks pass", 390 layout check "nothing overflows" across all 36 screens.
