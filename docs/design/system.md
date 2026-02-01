# NeuralFeed 3 design system

Source of truth for the v3 dashboard, popup, onboarding, nudges and share card. The tokens live in `design/prototype/src/tokens.css` and are written to be copied into `extension/src/ui/tokens.css` unchanged. The prototype in `design/prototype` shows every rule below on a real screen. Run it with `pnpm install --ignore-workspace && pnpm dev`.

Scope follows spec section 14 and D33 to D38. NeuralFeed covers the whole browser day, and later desktop apps through a menu-bar companion. The hero is **Active share**, and the day is a timeline of seven modes. Feeds are one section among several.

## 1. Principles

1. **Describe, don't judge.** Numbers say what happened. No colour, glyph or word marks a change as good or bad (D20, D31). Up and down look the same.
2. **One number, then the evidence.** Every screen opens with one figure and one plain sentence. Charts sit below as proof, never as the headline.
3. **Ink first, colour for categories.** Interface and single-series charts are warm neutrals. Colour appears only where it names a category: a mode, a topic, a platform. The single accent is for actions.
4. **Private by construction, said plainly.** Wherever data is shown, the screen says what is and isn't kept, in one sentence a non-technical person can check.
5. **Ask, never scold.** Nudges and goals are questions with two equal answers (D32). Nothing blocks, counts down or shames.

## 2. Type

Inter Variable for the interface, figures included: durations, percentages and deltas are Inter with tabular figures. JetBrains Mono is used only for clock times (18:22–18:40) and axis ticks, the two places where a fixed-width time reads as a time. Every figure uses `font-variant-numeric: tabular-nums`, so columns of numbers line up and live counters don't jitter. Weights are 400, 500 and 600 only.

| Role | Size / line height | Weight | Tracking | Use |
|---|---|---|---|---|
| display | 64 / 64 | 600 | -0.045em | Hero figure (Active share) |
| title-1 | 32 / 40 | 600 | -0.024em | Page titles |
| figure | 28 / 32 | 600 | -0.022em | Tile figures |
| title-2 | 21 / 28 | 600 | -0.016em | Hero sentence, section heads |
| title-3 | 17 / 24 | 600 | -0.011em | Card titles, panel heads |
| body | 15 / 24 | 400 | -0.006em | Running text |
| small | 13 / 20 | 400 / 500 | -0.002em | Labels, list rows, buttons |
| label | 12 / 16 | 500 | +0.01em | Badges, legend, tile labels |
| mono | 12 / 16 | 400 / 500 | 0 | Clock times and axis ticks only |

- A percent sign or unit beside a figure is set at 0.62em in `--text-2`, so the number leads.
- The share card uses its own fixed sizes (a 176px figure) because it is a picture, not a page.

## 3. Space

A 4px base: `--space-0-5` 2, `1` 4, `1-5` 6, `2` 8, `2-5` 10, `3` 12, `4` 16, `5` 20, `6` 24, `8` 32, `10` 40, `12` 48, `16` 64, `20` 80. The 2, 6 and 10 steps exist only for optical fixes inside controls; layout uses multiples of 8.

## 4. Layout

**Dashboard, desktop (760px and up).**
- A 232px sticky sidebar, then a content column capped at 1088px with 48px side padding.
- A 12-column grid with 24px gutters.
- The hero splits 4/8: the figure on the left, the sentence and its chart on the right.
- Tiles come in rows of 4 (headline numbers) or 3. Panels pair 6/6.
- Under 1100px, 4-up tiles become 2-up and paired panels stack.

**Dashboard, 390px.**
- One column with 20px side padding. The sidebar becomes a top bar with the logo and a scrolling tab row.
- Tiles are 2-up. Tile deltas keep the arrow and amount but drop "vs last week".
- Tables turn into stacked rows. The Sites exclude action becomes an icon with the same accessible name.
- Hit targets are at least 44px tall on touch.

**Popup, 360 to 400px (designed at 380).**
- One column with 16px padding. A header (logo, settings), Active share with a day strip, three small figures, an intention picker, then one link to the dashboard.
- No scrolling in the default state at 600px tall.

## 5. Colour

Warm neutrals, one indigo accent. Every token is a `light-dark()` pair, so `color-scheme` switches theme with no JavaScript. `[data-theme]` forces one theme. Shadows can't use `light-dark()`, so dark shadows are swapped in a media query and under `[data-theme='dark']`.

| Token | Light | Dark | Use |
|---|---|---|---|
| --bg | #f6f5f1 | #0f0f0e | Page |
| --surface | #fdfcfa | #181816 | Cards |
| --surface-raised | #ffffff | #1f1f1d | Popovers, dialogs |
| --surface-sunken | #eeece6 | #141413 | Wells, tracks |
| --border | #e4e1d9 | #2b2a27 | Card edges (decorative) |
| --border-strong | #8a857c | #75716a | Inputs, switches (3:1) |
| --text | #1c1b19 | #edece9 | Primary text |
| --text-2 | #55514a | #b0aca4 | Secondary text |
| --text-3 | #6b665e | #8f8b83 | Tertiary text, axes |
| --accent | #4a42d4 | #8d88f6 | Primary action, focus, selection |
| --accent-text | #3f37c9 | #aaa6fa | Accent as text |
| --on-accent | #ffffff | #121126 | Text on accent |
| --danger | #a3271a | #ff9384 | Destructive actions only |
| --notice-text / -bg | #6b3f0c / #f8f0e3 | #f0c98e / #2a2014 | Errors and permission problems |
| --data-ink | #2b2a27 | #e4e2dc | Single-series data |
| --data-paper | #d6d2c8 | #45433e | The "rest" in part-of-whole bars |

**Contrast (WCAG 2.x, measured by `docs/design/palette-check.mjs`).**

| Pair | Light | Dark | Needs |
|---|---|---|---|
| text / bg | 15.78 | 16.23 | 4.5 |
| text-2 / bg | 7.23 | 8.48 | 4.5 |
| text-2 / surface-sunken | 6.68 | 8.15 | 4.5 |
| text-3 / bg | 5.22 | 5.65 | 4.5 |
| text-3 / surface | 5.55 | 5.24 | 4.5 |
| accent-text / bg | 7.40 | 8.72 | 4.5 |
| accent-text / accent-tint | 6.92 | 7.01 | 4.5 |
| on-accent / accent | 6.95 | 6.16 | 4.5 |
| danger / surface | 7.16 | 8.26 | 4.5 |
| notice-text / notice-bg | 7.93 | 10.23 | 4.5 |
| border-strong / bg | 3.36 | 3.95 | 3 (non-text) |
| accent / surface | 6.78 | 5.91 | 3 (non-text) |
| data-ink / data-paper | 9.51 | 7.63 | 3 (non-text) |

**One accent.** Indigo marks what you can do: the primary button, the selected tab, a switch that is on, focus. It never encodes data, and it never means "good".

**Neutral up/down.** A delta is mono text in `--text-2`: a small filled triangle, the amount, then what it compares with ("vs the week before", "vs Mon to Sat last week") in `--text-3`. **Tile footer, web and Mac:** the delta sits under the figure with its comparison on its own line; the foot of the tile is the day columns or a one-line note, never a comparison written as a note. Tile titles on a screen are all links to their drill-down or none are. The triangle points up or down in the same colour. Shares are compared in points ("6 pts"), durations in minutes. A change under 1 point or 1 minute reads "within 1 pt" with no triangle. Screen readers get "6 points more than last week".

## 6. Categorical palettes

Each palette was found by optimising OKLCH colours around hue anchors. Each is then checked under normal vision and Machado 2009 simulations (severity 1.0) of deuteranopia, protanopia and tritanopia. Two conditions must pass:

- a minimum CIEDE2000 of 12 between any two colours in the palette, in every vision;
- 3:1 contrast (WCAG 1.4.11, non-text) for every fill against both the surface and the paper fill (`--data-paper`) it can sit on.

The script self-tests its CIEDE2000 against Sharma's reference pairs and exits 1 on any failure. Run `node docs/design/palette-check.mjs`.

**Modes (7).** Create, Deep read and Learn are the active modes. They are grouped by a bracket above the bar ("Active 47%"), not by a shared hue, so no colour carries a value. In light mode Watch is a violet (L 0.42), not a near-black that reads as a hole in the bar, and Other is a neutral grey, so it never passes for Scroll's red.

| Mode | Light | Dark |
|---|---|---|
| Create | #496fbd | #6c90e6 |
| Deep read | #657c61 | #a5c39d |
| Learn | #947100 | #dfb446 |
| Scroll | #963c2d | #c57f58 |
| Watch | #5f279e | #9f869f |
| Communicate | #445970 | #7cc9d3 |
| Other | #595854 | #919489 |

**Dark band.** On a near-black surface, very light and very dark fills both shout: the first glows, the second disappears. Every dark categorical colour sits inside OKLCH L 0.62–0.79 and C ≤ 0.14, so no segment outweighs another. The check script fails any dark colour outside the band. Communicate moved from a saturated cyan to a muted teal so it no longer glows.

**Topics (6):** #4669bb, #8c3b03, #8f7148, #1b4a40, #6a4b74, other #717171. Dark: #a8aed6, #da6f70, #c9aa36, #3bc8a3, #987fdb, other #729599.

**Platforms (6):** YouTube #892623, TikTok #284748, Instagram #916481, LinkedIn #135db6, X #717360, Reddit #c6521b. Dark: #d4a780, #6ec3b2, #a484a6, #808de7, #8b9283, #c87c2d. These are data colours, not brand colours: brand reds and blues collide under CVD. In charts a platform is always named beside its dot; where a platform is identified (rows, cards, toggles) it carries its real mark (section 10a).

**Minimum CIEDE2000 (normal / deuteranopia / protanopia / tritanopia):**

| Palette | Light | Dark |
|---|---|---|
| Modes | 12.7 / 12.7 / 12.8 / 12.7 | 17.3 / 13.0 / 13.2 / 13.3 |
| Topics | 17.5 / 13.6 / 14.5 / 14.0 | 14.9 / 13.7 / 14.1 / 13.7 |
| Platforms | 20.1 / 15.4 / 15.4 / 15.5 | 14.4 / 12.5 / 12.6 / 13.2 |

**The trade.** 3:1 against the paper fill (#d6d2c8) as well as the surface leaves a narrow lightness window in light mode, so seven mode colours cannot all be far apart. Light modes give up separation (minimum 12.7, down from about 21) to make every fill a real graphical object; all pairs still clear the pass line of 12. Segments keep their 2px surface gaps and every colour is still labelled in text.

## 7. Elevation, radii, focus

- **Shadows.** `--shadow-1` (resting card, nearly flat), `--shadow-2` (popover, toast, nudge card), `--shadow-3` (dialog). In dark theme each shadow adds a 1px white hairline at 4 to 8%, because shadows don't read on near-black.
- **Radii.** 4 (badges, bars), 6 (controls), 8 (inputs, small cards), 12 (cards, panels), 16 (dialogs, share card, popup), full (pills, switches). Nested radius is the outer radius minus the padding.
- **Focus.** `:focus-visible` only: a 2px `--accent` outline with a 2px offset on every interactive element, Radix triggers included. Never removed, never replaced by a colour change alone. A skip link opens every dashboard page.

## 8. Motion

| Token | Value | Use |
|---|---|---|
| --duration-instant | 80ms | Press states |
| --duration-fast | 140ms | Hover, switch thumb |
| --duration-base | 200ms | Popover, segmented indicator |
| --duration-slow | 320ms | Dialog, view change, toast |
| --duration-data | 560ms | Bars growing on first paint |
| --stagger | 40ms | Between sibling bars |
| --ease-out | cubic-bezier(0.22, 1, 0.36, 1) | Entrances |
| --ease-in | cubic-bezier(0.55, 0, 1, 0.45) | Exits |
| --ease-spring | linear() spring with 7% overshoot | Segmented indicator, nudge entrance |
| --rise | 6px | Vertical travel on entrance |

- Views fade and rise 6px.
- Data animates only on the first paint of a view, never on a filter change, so comparisons stay put.
- The Motion library handles layout animations: the segmented indicator (`layoutId`), toast stacking, Sites row removal and onboarding steps.
- **Signature moments.** The day strip scrubs: drag across it (or Shift and the arrow keys) and the hero figure recomputes for that stretch with a 200ms ease. The toolbar ring unfurls into the popup with a 420ms clip from the icon and folds back in 200ms. Onboarding step 1 draws a sample day over about 900ms while 61% counts up; step 3 moves the ring into the toolbar slot after 1.4s with a shared layout animation. Goals met pulse their tick once, never confetti.
- **The block page breathes.** A 5-second pause: a circle grows over 2.5s and shrinks over 2.5s on a sine ease (0.37, 0, 0.63, 1), labelled "Breathe in" and "Breathe out". "Open for 5 minutes" counts down beside it and unlocks at the end. Under reduced motion it becomes a bar that fills once.
- **Checked with motion on.** `scripts/motion.mjs` films each moment in Playwright with `reducedMotion: 'no-preference'` at fixed time points (`screenshots/motion-5`).
- **Reduced motion.** Under `prefers-reduced-motion: reduce`, slow becomes fast, data and stagger go to 0, rise goes to 0 and the spring becomes ease-out. Motion's `MotionConfig reducedMotion="user"` is set at the root. Nothing moves that isn't needed to follow a change.

## 9. Data visualisation

Charts are hand-built SVG on `d3-scale` and `d3-shape` (D37), measured with `ResizeObserver`. Chart containers use `contain: inline-size` so a measured width can't feed back into its parent.

- **Part of a whole is a single stacked bar,** never a pie or donut. Segments are separated by 2px gaps and labelled directly, by legend or inline.
- **The day is a timeline.** A finished day runs 08:00 to 04:00, with time away as the track. Days roll over at 04:00, so a 01:00 session belongs to the evening that started it. Bedtime is a dotted line. **A day in progress uses one scale on every screen** (Today, the popup, the Mac panel, onboarding): it ends an hour past now or half an hour past bedtime, whichever is later, so the 23:00 line is always on it; the rest of the day to 04:00 is a stub. Today shows "now" as a labelled solid line.
- **One series is ink.** Feed time, quick skips and the week trend are `--data-ink` on `--data-track`. **No exaggerated baselines:** a bar or area starts at zero; the week trend's scale is fitted to its values, so it is a line with no fill and both ends labelled with their figures. A single highlighted day (the longest session) is ink; the others are paper.
- **Comparisons are ticks, not second bars.** Last week is a thin `--text-3` tick on each bar.
- **Chosen for you** uses ink for suggested, a 45-degree hatch for sponsored and paper for followed or searched. It reads in greyscale.
- **Axes are mono 11/12px in `--text-3`.** There are no gridlines and no y-axis on small multiples. Tick spacing adapts to width; labels that collide are dropped, never overlapped.
- **One fill rule.** Categorical colour only where the category is the point (modes, topics, platforms). A single series, a ranking or a bar list is ink on track. Topics and Modes bar lists are ink with a swatch beside the label and a delta column drawn like every other delta: a triangle and the amount.
- **The typical day.** Behind Today's strip sits a 25% ghost of the typical day for this weekday, so "earlier than usual" reads without a second chart.
- **Keyboard on strips.** Strips are a roving-tabindex list: arrows move span to span, Home and End jump, Up and Down change day on the week strips, Shift and the arrows select a stretch, Escape clears. Each span shows a tooltip such as "Create · github.com · 10:05–11:48 · 1 h 43 min".
- **Day by hour.** After bedtime, an empty hour is a filled cell in the band tint of the hours chart above it, never an underline.
- **Goal meter.** A 4px ink fill on a track, a 2×12 goal tick in `--text-3` that turns ink when met, and a label "47% · goal 40%".
- **Axes always show 08:00** as the first tick, and the end of the window.
- **Every chart has a text equivalent:** an `aria-label` sentence on the chart (`role="img"`) that names each value.

## 10. Iconography

- 16px icons on a 16px grid with a 1.5px stroke, round caps and joins, and `currentColor`. Drawn in `icons.tsx`, not pulled from a set, so weight matches Inter at 13 to 15px.
- An icon is never the only label, except the Sites exclude icon at 390, which keeps an `aria-label`.
- Tables become stacked rows (Sessions, Then and now); bars that stand for amounts stay scaled to them (Sites); section links wrap rather than scroll sideways. `scripts/screenshots.mjs` fails the run on any horizontal or text overflow at 390.
- The mark is a rounded square with three bars of decreasing length, for a feed read as lines.

## 10a. Logos

- **Platforms** use their real marks from Simple Icons (CC0, version 16.41.0), bundled as SVG paths in `brand-paths.ts`; nothing is fetched. Marks are monochrome by default and take the brand colour only where the platform is being identified: platform rows, feed insight cards and onboarding toggles. Charts never use brand colour.
- **LinkedIn is the documented exception among the 6 platforms.** Simple Icons carries no official LinkedIn mark, and we don't draw one, so LinkedIn uses the neutral tile with the Social glyph (a speech bubble) on every screen: feeds, toggles, Limits, Today's list, the popup and the Mac app. The same glyph, always; never a letter "in".
- **LinkedIn, Amazon, Slack and OpenAI** are not in Simple Icons (their owners asked for removal), so they get a neutral tile with their category's line glyph (a speech bubble for social, a bag for shopping, an envelope for communication, a sparkle for AI assistants). Never a letter: a letter reads as a broken image. Do not hand-draw their marks.
- **Other sites** use Chrome's favicon cache: `chrome-extension://<id>/_favicon/?pageUrl=https://<domain>&size=32` with the `favicon` permission. It reads the local cache and makes no network request. A missing favicon falls back to the same neutral category-glyph tile.
- **Tile sizes:** 20, 24 and 32px tiles with 12, 14 and 20px glyphs and 5, 6 and 8px radii. Light: sunken fill. Dark: raised fill with a 1px inset border, and near-black marks (X, TikTok, GitHub) switch to `--text` so they stay visible.
- **Trademarks.** The marks belong to their owners and are used only to name the service the data comes from, never to suggest endorsement.

## 11. Voice and microcopy (D31)

- **Behaviour only.** Say "47% of your time on screen went to creating, deep reading and learning". Never "your brain", "healthy", "toxic", "addicted", "dopamine", "rot" or a score of a person.
- **Neutral comparisons.** "Up from 41%", "6 pts vs last week". Never "better", "worse", "improved" or "only".
- **Name who chose.** "Suggested or promoted", "chosen for you". Never "the algorithm is manipulating you".
- **Questions for nudges.** "20 minutes so far. Keep going?" offers two equal buttons, "I'm done" and "Keep going", plus "Don't ask again today".
- **Privacy in one sentence, stating what is not kept.** "Only the domain is kept: never addresses, page titles or text."
- Sentence case everywhere; no exclamation marks; numbers as digits; 24-hour times; "min" and "h"; en dash in ranges.
- **Non-breaking spaces** join every number to its unit ("6 h 2 min", "30 s", "6 blocks", "3 pts"), so a figure never wraps; `minutes()` does it, and `check:data` fails on a plain space before a unit in the source.
- **Period words.** The week in progress is "this week". A past week's pages (Week 50's readout, Feeds, Sites) call it "that week" and its comparison "the week before"; they never say "this week". First-week comparisons say "Comparisons start Monday".
- **Errors say what happened, what wasn't lost and what to do.** "The browser's local database didn't answer. Nothing was lost, and tracking continues."

## 12. Definitions used on screen

- **Active share.** Time in Create, Deep read or Learn as a share of attended time on screen.
- **Focus block.** A stretch of 25 minutes or more creating, deep reading or learning, with gaps under 60 seconds (D39). Counted automatically; a 40-minute video is not a focus block.
- **Focus timer.** A session you start (25, 50 or 90 min) that applies your site and app rules. It is never called a focus block.
- **Switches per hour.** Changes between modes that last at least 30 seconds, per hour on screen. A typical day runs 6 to 12.
- **Chosen for you.** The share of feed posts on screen that a platform suggested or promoted, rather than ones you followed or searched for. Feeds only.
- **After bedtime.** Feed time after the bedtime set in Settings (23:00) and before 04:00, as in the spec. The tile, the goal, its nudge, the suggestion and Settings all use these words; time in other sites after bedtime does not count.

## 12a. Focus tools (spec §15–16, D40–D43)

- **Always on (D43).** Recording starts when the extension is on and runs whenever Chrome is open. There is no start button anywhere. The popup shows "Recording · on this device" with Pause; onboarding step 3 says so and offers the Mac companion for time outside Chrome (none, downloading, waiting, connected).
- **Site rules.** Block, Limit (daily minutes) or Schedule (days and hours). Added from a dialog with domain autocomplete from your own sites, ranked by this week's time. Each rule can also apply while the focus timer runs; when all of them do, the section says so once instead of tagging every row. Feature switches name what they hide ("Hide Shorts"), so on always means hidden. At 390 a row's Edit and Remove sit behind a 44px More menu.
- **Focus sessions** are a blocking control, not a recording control: 25, 50 or 90 minutes from the popup or the Focus timer panel at the top of Limits, both summarising what it blocks from one source (`TIMER_SCOPE`: "Blocks 4 sites, Reels, Shorts and X For you"), applying every rule marked for sessions, with a running state ("18 min left") and End now.
- **Feature blocks (D41).** Per platform, with its mark: Instagram Reels and Explore; YouTube Shorts, Home feed and Comments; TikTok For You; X For you and Explore; Reddit Popular and All; LinkedIn Feed at URL level only, with a note that NeuralFeed never changes how LinkedIn looks. "Hide suggestions" switches sit under each platform. While a feed has no Chrome access (Reddit since 11 Dec), its switches are disabled and shown off, with a "Needs access" badge linking to the feed.
- **Block page.** Calm, names the rule ("x.com is paused until 12:00. Your weekday morning schedule, set on 30 Nov."), a 5-second breathing pause, then two equal buttons: Close tab and Open for 5 minutes. It shows how often you opened it this week and links to the rule. A feature block says what still works: "Reels are off. Your messages and posts still work."
- **Limits, not Focus.** The tab that holds rules, feature switches and the timer is called Limits, so "focus" means only the automatic focus blocks and the timer you start.
- **Effects are before and after, never cause.** "YouTube time was 36% lower in the 2 weeks after you hid Shorts than in the 2 weeks before", with the change date and "Before and after, not proof." Never "since", "fell because" or "thanks to".
- **A limit carries its own nudge.** A site with a daily limit has no separate goal: the goal's nudge becomes the limit's warning step ("30 min a day, a nudge at 20"), drawn as a tick on its meter. Goals are kept for sites without a limit, so the nudge sample uses one of those.
- **Rules show when they were set** ("Since 30 Nov"), so a reader can match them to the record.
- **Reminders (D42).** Your own words in four kinds: at a time ("14:00 weekdays: stretch"), every so often ("every 60 min of screen time: look away for 20 s"), and on behaviour ("after 20 min scrolling: is this still what you wanted?", "on opening linkedin.com: you came for messages"). Shown as a system notification or a card on the page (never a card on LinkedIn). At most one every 10 minutes.

## 12b. Retention without dark patterns

- **Earn the return with something new each day.** The first week has an arc on Today: day 1 the live counter, day 2 the Today readout, day 3 the first focus-block insight, day 5 a feed insight, day 7 the Week readout.
- **The ambient hook is the toolbar icon**: today's modes as a ring that fills through the day. No badge counts.
- **Notifications are opt-in and one line**: the evening wrap-up at a time you choose ("Today: 61% active, 5 focus blocks, longest 1 h 43 min on github.com"), the Sunday readout, and goal met. Settings previews each.
- **Copy rules.** Say what happened in minutes, modes and sites. No exclamation marks, emoji, streaks or badges. Nothing is sent for a missed day or a missed goal. Each notification can be turned off from itself.
- **The week in progress is the default Week.** Week opens on 14 – 20 Dec "so far", compared with Monday to Saturday last week; the full readout of Week 50 is one link away and labelled "Last week" wherever its figures appear (Sites, Feeds, Limits).
- **The first week starts on install.** Figures say "since Thursday"; the days before install are hatched and labelled "Not installed yet", never drawn as empty days. Pending comparisons read "Compared from Monday".
- **Never suggest a goal you already have.** The suggestion is the feed with the most time that no goal or limit covers, capped 10 minutes a day under its average (Week 50: "Keep YouTube under 40 min a day").
- **One suggested goal a week**, from the week's biggest change, which you can set or dismiss.
- **Then and now** appears after four weeks: the first week against the last, side by side.
- **Celebrate quietly.** A met goal turns its tick ink and pulses once.

## 12c. The Mac app (D44)

The same tokens and components render in three places: the Mac app window, the extension's dashboard page, and the extension popup. The Mac layer only adds the platform chrome below.

- **Scope labels.** Every Active share figure, notification and share card says what it counts: "in Chrome" or "whole Mac". With the Mac app connected, the extension's dashboard shows the Mac's numbers under the same label, and the menu-bar panel splits them in one line: "Chrome 7 h 51 (feeds 1 h 57) · Apps 2 h 44".
- **Scope.** The app counts Chrome and apps together, so its Today, Week, menu-bar panel and notifications all quote one set of Mac totals (for example 10 h 35 min on screen, 60% active). The extension's own screens count Chrome only. One seed in `data.ts` feeds both, and `ScopeProvider` picks the set.
- **Type.** In the Mac app, `--font-ui` becomes the system stack (`-apple-system`, SF Pro) and `--font-mono` becomes SF Mono. Sizes, weights and the mono rule stay the same; notification times use the system face, never mono.
- **Dates.** One format, day first, on the Mac and in the extension: "Sat 19 Dec", "7 – 13 Dec", "Saturday 19 Dec".
- **Window.** Traffic lights inset into a 220px translucent sidebar that shows the desktop through it (vibrancy: 62% surface tint with a 40px blur and 1.8 saturation), 0.5px hairline divider, a 12px window radius. Sidebar rows are 28px, 13px text, icons in the accent; the selected row is a neutral tint, as in Finder. The sidebar holds the five views only.
- **Unified toolbar.** A 52px translucent strip over the content carries the view title and its period ("Week 50 · 7 – 13 Dec"), the date arrows and Share. The page below keeps only its description. At 1240px the mode legend runs 4 + 3, the hero pads 24px and the strip is 48px, so the tiles sit above the fold of a 900px screen.
- **Settings.** Its own window, opened with ⌘,, in the system accent (blue by default) rather than the app's, with the zoom button disabled: a toolbar of five panes (General, Tracking, Feeds, Notifications, Privacy) and grouped forms with the label left and the control right, as in System Settings.
- **Menu bar.** An 18pt template glyph (8 segments round a centre dot, filled clockwise from 12 for today's active share and outlined for the rest, one colour that macOS tints; solid segments and the dot keep it from reading as a spinner) is the only status item. Its panel is an NSPopover-style surface (system material, 10px radius), 360px wide: Active today with the ring, the day strip, Chrome / Apps / Feeds minutes, the focus timer (25, 50, 90 min, Start timer), and a native-style menu (Pause for 1 hour, Open NeuralFeed ⌘O, Settings… ⌘,, Quit ⌘Q).
- **Notifications** come from NeuralFeed under its own icon and arrive with Chrome closed. The board shows only times before now, newest first; a future one (the 21:00 wrap-up) appears only as a labelled preview. Actions are at most two short words ("Open Today", "Done", "Snooze").
- **App icon.** A paper squircle (superellipse, n = 5) with an 824px body in a 1024 canvas, today's ring at keylines 196 and 296, the feed mark in the centre, and the grid's built-in shadow (12px down, 14px blur, 28%). A dark variant swaps the paper for graphite and the arcs for their dark-band colours. Arcs use the palette's mode colours. At 16 and 32px it is a simplified drawing: no shadow, a body that fills more of the canvas with a one-pixel hairline edge, and a heavier ring (active share in Create, the rest as track) around one Learn-coloured dot, because the bars read as a menu icon at that size.
- **First run** is three steps in a 640 x 680 window, the step dots centred above the buttons: (1) welcome, with Chrome as one optional row (add, waiting, connected); (2) what to record: the front app, open at login and the six feeds, every switch off; (3) what to be told: the Sunday readout on, the evening line off with its preview shown. Continue is never blocked. It ends on Open Today.
- **One accent app-wide.** The Mac app's AccentColor follows the system accent (blue by default) on every control: buttons, switches, links, selection and focus rings, in the window, the first run and Settings. Indigo appears only where it is data.
- **App rules are switches.** Each app during the focus timer is a switch named "Hide <app> during focus": on means hidden.
- **First run step 2 waits for something to record:** Continue stays disabled, with "Turn on one thing to record" beside it, until the front-app switch or a feed is on.
- **Respectful defaults.** Nothing is on that the person did not turn on, except the Sunday readout. Onboarding in Chrome preselects no scope; Continue waits, and says so, until one is chosen.
- **Limits on the Mac** lead with apps: hidden apps come back when the timer ends.
- **Apps during the focus timer.** Each desktop app is Hide or Allow while the timer runs. Hidden apps are hidden and their notifications wait, then come back when it ends. App icons are simulated in the prototype from Simple Icons marks on brand-coloured squircles (a neutral glyph tile when absent, such as Slack); the app shows the real icon from the system.

## 12d. One record behind every screen

**Every week has its own log.** Week 50 is authored; this week's Monday to Friday are generated with a fixed seed in the habits of last week's days, under the rules that held; the first week is this week's Thursday, Friday and today. `check:data` fails when a day's row appears on two dates or two weeks quote the same most-focus day. **The focus total is the blocks' length,** never active time: short active stretches stay out (the Mac's 4-minute Notion stretch). When every active stretch is a block, Today's tile names the longest instead.

Spans are merged into **stretches** before anything is counted: neighbouring spans in one mode, with under a minute between them, are one stretch, and a focus block is a stretch of 25 minutes or more, even across sites ("in Xcode and on figma.com"). Today, Week, notifications and nudges all count from the merged timeline.

Every demo figure is derived from one event log in `data.ts` (the week's and today's spans, with posts and how they were chosen). `npm run check:data` (`scripts/check-data.ts`, also part of `npm run build`) fails the build when screens could disagree: focus time over site time, feed totals that differ between views, time recorded on a hidden feature, an always-blocked site or a paused feed, a schedule or limit broken after it was set, first-week figures that don't add up, a trend or notification that quotes another number, causal wording, or a claim about more weeks than were recorded. It also recomputes focus blocks independently per day, checks the focus-timer notification against the log minute by minute, rejects a goal on a site that has a limit, and requires every nudge sample to be backed by the log.

## 13. Components and states

The error state keeps the page's normal column: the banner sits at the top of the same page as the cached readout, never wrapping a second page.

Each lives on `#/system` in the prototype, in both themes.

| Component | States |
|---|---|
| Number tile with delta | default; no comparison (first week); delta within 1; with mini chart; with a scope badge ("Feeds"); loading |
| Readout row | default, comparison, hidden context at 390 |
| Insight card | default, paused (needs permission), hover, focus |
| Stacked share bar | modes, chosen-for-you (ink, hatch, paper), unlabelled remainder |
| Hour-of-day strip | default, after-bedtime region, peak label, empty hours |
| Day strip / week strips | in progress (now line), complete, bedtime marker, focus highlight |
| Session list row | default, focus-block tag, feed tag, stacked at 390 |
| Platform toggle | on, off, asking Chrome (pending), needs permission, read-only (LinkedIn) |
| Goal progress | under target, over target, direction over / under |
| Intention picker | collapsed, expanded, chosen, skipped |
| Nudge card | long scroll, goal crossed, LinkedIn system notification |
| Share card | 1200 x 630, 1080 x 1350, light and dark |
| Empty / loading / error | nothing yet, skeleton, database error with retry |
| Toast | info, undo, auto-dismiss after 5s |
| Dialog | confirm, type-to-confirm delete, Esc and focus return |
| Segmented control | 2 to 4 options, keyboard arrows, animated indicator |
| Switch | on, off, disabled, focus |
| Scope card | Feeds only, Whole browser, selected, focus |
| Badge | on, off, attention, pending |
| Site icon / platform mark | 20, 24, 32; mono, brand; favicon, letter fallback; light, dark |
| Mode ring | toolbar 22px, popup; in progress |
| Site rule row | block, limit with meter, schedule, during the focus timer; edit, remove with undo; More menu at 390 |
| Feature switch card | features, hide suggestions, LinkedIn note |
| Block page | site rule, feature block; breathing, ready, opened; reduced motion |
| Focus session control | lengths, running, ended |
| Reminder row and dialog | time, interval, behaviour; notification or card; preview |
| macOS notification / reminder card | wrap-up, readout, goal met, focus ended, reminder |
| Companion card | none, downloading, waiting, connected |
| First-week arc | done, now, next |
| Mac window and sidebar | light, dark; selected, hover |
| Menu bar panel | idle, focus running, paused |
| App icon | light, dark, on the grid, 16 to 256 |
| App rule row | hide, allow; with a note |
| First-run step | 1 to 6; waiting, connected |

Radix UI supplies the accessible behaviour for Switch, ToggleGroup (segmented), Popover (definitions), Dialog and RadioGroup (scope). The styles are ours, keyed on `data-state`.

## 14. Open questions

- **Focus block definition** settled by D39: active modes only.
- **Focus sessions vs always on.** D43 removes starting a recording. Focus sessions stay as an optional blocking timer; recording never depends on them.
- **Mode colours carry no value,** but Active is still a grouping the user sees as the goal. Watch that the bracket doesn't read as a judgement.
- **Light-mode categorical fills near 2:1** against the surface. These rely on gaps and labels (section 6).
- **Share PNG export** is simulated in the prototype. The production card needs a real raster step (OffscreenCanvas or an SVG to PNG pass).
- **Topic and platform palettes** share hue families. They never appear in the same chart, but a screen can show both.
