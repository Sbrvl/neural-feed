# Scoring methodology

Scoring version: **3.0.0** (`SCORING_VERSION` in [`packages/core/src/domain.ts`](../packages/core/src/domain.ts)). Every number is computed by pure functions in [`packages/core/`](../packages/core/) (`@neuralfeed/core`), with no browser APIs, and each has unit and property tests.

This page says exactly what NeuralFeed counts, how each number is defined, which thresholds it uses and why, and what the numbers cannot tell you.

## 1. What NeuralFeed measures, and what it does not

NeuralFeed measures **behaviour on your own device**: which sites and apps were in front of you while you were active, what you were doing there (writing, reading, scrolling, watching), and, in six feeds, who chose the posts you saw. It never measures your brain, your attention span, your mood or your health, and it makes no claim about them (D17, D31).

That restraint follows the evidence:

- The link between heavy media multitasking and attention is **correlational and replicates poorly**. Ophir et al. (2009) reported that heavy media multitaskers did worse on task switching; the Wiradhany and Nieuwenstein (2017) meta-analysis found a small pooled effect (d ≈ 0.17) with signs of publication bias, and a field study by Lin et al. (2024) found no effect. None of this supports a per-person score of cognitive harm.
- NeuralFeed 2 predicted an _average_ brain response to clips with TRIBE v2. That model did no better than simple motion and loudness baselines at tracking viewer behaviour, so it is no longer part of the product (D17, D30). Its documented research service remains in [`service/`](../service/); the 2.0.0 methodology is in this file's git history.

Wording follows from this (D31): numbers describe what you did ("you scrolled", "on screen"), never states ("addicted", "healthy"). Comparisons are against your own past only, with no norms, ranks or percentiles, and up or down is never shown as good or bad (D20).

## 2. From events to daily rollups

### Raw records

| Record     | Holds                                                                                                                             | Kept    |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------- | ------- |
| Visit      | A registrable domain (or a desktop app category), the site category, ordered **mode segments**, a word-count bucket and a topic   | 30 days |
| Impression | A focal visit of at least 1 s to one feed item: its dwell, platform, **source** for that visit, and whether "see more" was opened | 30 days |
| Session    | Contiguous feed activity on one platform, with its length, impressions and **fast passes** (focal visits under 1 s)               | 30 days |
| Item       | A post's platform, format, source when first seen, topic and author handle; never its text                                        | 30 days |

Every attended second belongs to exactly one mode segment and, on a feed, to at most one focal item (D21, D33). A second is _attended_ when the tab is visible, the window focused, and there was input in the last 60 s or a video is playing. Segment lengths are therefore attended time, and the sum of mode time can never exceed wall-clock time.

### Days

A feed day runs from **04:00 to 04:00 local time** (`dayKey`), so a late night counts with the evening before. Day boundaries are computed on the local wall clock, so daylight-saving changes never move them: a spring-forward day is 23 hours long and a fall-back day 25. The background splits sessions and visits at `dayStart`, so every record belongs to one day.

### Rollups

`buildDailyRollups(day, records, settings)` folds one day's raw records into one rollup per **scope**: each of the six feed platforms, `web` (every other site) and `desktop` (the companion app). Rollups hold sums, histograms and lists only, never medians or finished metrics (D29), so totals over any days and scopes are a sum (`sumRollups`). The sum is commutative, and associative as long as the creators involved fit under the 50-creator cap; property tests check both laws. The current day is rebuilt from raw data; closed days are frozen.

| Field                     | Definition                                                                                                                                                                                                                                                                             |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `attendedMs`              | Total length of the scope's mode segments. Equals the sum of `msByMode`, of `msByHour` and of `msByCategory`.                                                                                                                                                                          |
| `msByMode`                | Attended time per mode: create, deep read, learn, scroll, watch, communicate, other.                                                                                                                                                                                                   |
| `msByCategory`            | Attended time per site or app category.                                                                                                                                                                                                                                                |
| `msByHour`                | Attended time per local hour, cut on the local clock (DST-safe).                                                                                                                                                                                                                       |
| `afterBedtimeMs`          | Attended time between your bedtime (default 23:00) and the 04:00 rollover. A bedtime after midnight, such as 01:00, gives 01:00–04:00. Bedtimes must fall between 18:00 and 03:59; anything from 04:00 to 17:59 is refused, because the window would cover the working day or nothing. |
| `itemsSeen`               | Impressions plus fast passes: every item that held focus.                                                                                                                                                                                                                              |
| `impressions`             | Focal visits of at least 1 s.                                                                                                                                                                                                                                                          |
| `quickSkips`              | Items seen for less than 3 s, fast passes included.                                                                                                                                                                                                                                    |
| `dwellHistogram`          | Items seen per dwell bucket, edges 0, 1, 2, 3, 5, 10, 20, 30, 60, 120 and 300 s. Sums to `itemsSeen`.                                                                                                                                                                                  |
| `msBySource`              | Impression dwell by who put the post there that time: followed, suggested, sponsored, searched or unknown.                                                                                                                                                                             |
| `msByTopic`, `msByFormat` | Impression dwell by topic (24 topics plus unclassified) and by format.                                                                                                                                                                                                                 |
| `creatorMs`               | Impression dwell per creator, keyed by a 53-bit hash of platform and handle, top 50 per day. Raw handles are never in rollups.                                                                                                                                                         |
| `sessionMs`               | Length of each session that started this day, longest first.                                                                                                                                                                                                                           |
| `switches`                | Changes of site or mode between neighbouring segments less than 5 minutes apart, counted in the scope switched to.                                                                                                                                                                     |
| `focusBlocks`             | Length of each focus block (below), in the scope where it started.                                                                                                                                                                                                                     |

**No instant counts twice.** When two tabs report the same moment, the earlier segment keeps it. Desktop time shown while a browser visit idled is kept as attended time but never counts as a switch.

**Desktop time.** The companion reports the frontmost app's category and mode. Where the browser reports attended time, desktop time is trimmed, because the browser knows that time in more detail. The companion sees only which app is in front, so a desktop mode is the default for that app (an IDE is creating, a PDF reader is deep reading), not a measurement of what you did in it.

### Sessions

`sessionise` groups focal visits per platform: a visit continues a session when it starts less than **5 minutes** after the session's last activity, on the same feed day. Five minutes bridges a short look elsewhere without merging a morning and a lunchtime scroll. A session's length is the sum of its focal dwell, capped at its wall-clock span, so time between posts is not counted.

### Focus blocks

A focus block is **25 minutes or more of one active mode** (creating, deep reading or learning), in which every break from that mode, idle or elsewhere, is **shorter than 60 seconds** (D39). Twenty-five minutes is the familiar work interval and long enough to exclude ordinary bursts; 60 seconds lets you glance at a message without ending the block. A long video is not a focus block. Blocks are found left to right and the scan resumes after each block, so blocks never overlap. Only the time in the block's own mode counts towards its length.

### Switches

A switch is a change of site or mode that holds. Neighbouring attended time on one site in one mode forms a stretch, and a stretch counts as a switch when it lasts at least **30 seconds** (`SWITCH_MIN_DWELL_MS`) and differs from the last stretch that did. A glance at a message and straight back is therefore no switch at all, and a burst of flicker cannot inflate the count. A change after a pause of 5 minutes or more is a fresh start, not a switch. Tab changes within one site in the same mode are not visible and are not counted.

## 3. The numbers

Each metric returns `null` when its window does not hold the data it needs, and the UI then shows no number rather than zero.

### Headline

| Number            | Definition shown in the UI                                                                                | Formula                                                                 | Null when                                        |
| ----------------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------ |
| Active share      | Share of your time on screen spent writing, deep reading or learning.                                     | (create + deep read + learn) / all mode time                            | no attended time                                 |
| Focus blocks      | Stretches of 25 minutes or more of writing, deep reading or learning, with no break longer than a minute. | count of focus blocks                                                   | no attended time                                 |
| Switches per hour | Changes of site or activity per hour on screen.                                                           | switches / attended hours                                               | under 15 min attended, where a rate is too noisy |
| Chosen for you    | Share of your feed time spent on posts you didn't follow or search for (suggested or sponsored).          | (suggested + sponsored) / (followed + suggested + sponsored + searched) | no feed time with a known source                 |
| After bedtime     | Minutes on feed sites after the bedtime you set, until 04:00.                                             | sum of `afterBedtimeMs` over feed scopes                                | no data at all                                   |

Unknown sources are **left out of the chosen-for-you denominator**, not counted as either side: a page the adapter could not read says nothing about who chose it.

### Feeds drill-down

| Number               | Definition shown in the UI                               | Formula                              | Null when                                 |
| -------------------- | -------------------------------------------------------- | ------------------------------------ | ----------------------------------------- |
| Feed time            | Minutes a feed post was on screen while you were active. | sum of `msBySource` over feed scopes | no data at all (a day with no feeds is 0) |
| Quick skips          | Share of posts you moved past within 3 seconds.          | quickSkips / itemsSeen               | no items seen                             |
| Longest feed session | Your longest continuous time in one feed.                | max of `sessionMs` over feed scopes  | no sessions                               |

Three seconds is about the time needed to take in a short post; moving on sooner is a skip. Fast passes under 1 s are in both the count and the denominator, so the share is not inflated by leaving them out.

## 4. Comparisons

- **Week over week** (`weekOverWeek`): change and relative change for each number. Relative change is undefined when last week was 0.
- **Weeks compare like with like.** Only this week's closed days count: today is left out until it ends, and until one day of the week has closed the Week readout shows totals and no comparison. Each number is the mean of its daily values, so feed time, focus blocks and after-bedtime time are per day and the longest feed session is the mean of each day's longest. Earlier weeks contribute the same weekdays only: on a Thursday, Monday to Wednesday of each earlier week.
- **Today is not compared while it runs.** Every number builds up through the day in its own rhythm (work in the morning, feeds in the evening), and rollups keep only attended time per hour, not modes or sources per hour, so a morning cannot be compared fairly with whole days. `todayReadout` gives a live summary instead; once the day closes, `dayReadout` compares it with earlier whole days on every number.
- **Which numbers moved most.** Each number gets a robust z-score against its own history: for a closed day, the earlier days once at least **7** have data; for Week, the matching weekdays of up to the last **4 weeks**, as daily values, once at least **14** such days exist across at least two earlier weeks (a z-score over four weekly values would rest on too little).

  `z = (value − median) / max(1.4826 × MAD, 0.05 × |median|)`, clamped to ±10.

  The median and MAD resist the odd unusual day. 1.4826 × MAD estimates a standard deviation for normal data. The 5% floor keeps a flat history from turning tiny changes into huge scores. The score is scale-free, so changing units (minutes or milliseconds) never changes the ranking; a property test checks this. Before its 14 days exist, the week readout ranks by plain relative change against the same days of last week and says "than last week", never "than usual". The z-score is used **only to choose what the sentence mentions**; it is never shown as a number.

- A number is mentioned only if |z| ≥ 1 (or a relative change of at least 10% before z-scores apply), **and** it changed by a material amount: 5 minutes, 5 percentage points, half a focus block, or 1 switch per hour. At most two numbers are mentioned.

## 5. The readout

`todayReadout`, `dayReadout` and `weekReadout` return one deterministic sentence and the movers behind it:

| State      | When                          | Example                                                                                        |
| ---------- | ----------------------------- | ---------------------------------------------------------------------------------------------- |
| Empty      | nothing recorded              | "Nothing recorded yet today."                                                                  |
| First week | not enough history            | "This week so far: 34 h 6 min on screen, 44% of it active. Comparisons start next week."       |
| Steady     | nothing passed the thresholds | "Much like usual: 5 h on screen, 60% of it active."                                            |
| Moved      | one or two movers             | "More of that day was active than usual: 3 h of writing and deep reading, and fewer switches." |

The lead number may carry a detail: the active or passive modes behind an active-share change, the format that holds at least half of the feed time behind a chosen-for-you change, or feed time per day. Every pairing of numbers and directions is tested to read as one sentence with no judgement words.

## 6. Goals

Goals are opt-in and evaluated on one day's rollups (`evaluateGoal`):

| Goal                 | Value                                                 | Met when                              |
| -------------------- | ----------------------------------------------------- | ------------------------------------- |
| Budget               | attended minutes on a platform, or in a site category | at or under the daily limit           |
| Chosen-for-you cap   | chosen-for-you share                                  | at or under the cap                   |
| Scroll-share cap     | scroll time / attended time                           | at or under the cap                   |
| Active-share minimum | active share                                          | at or above the minimum               |
| Bedtime              | feed minutes after bedtime                            | at or under the allowance (default 0) |

Share goals wait until their denominator holds **10 minutes**, so the first few posts of a day cannot trip a cap. `goalCrossings` reports a goal the moment it goes over or is reached, at most once per goal per day however often progress crosses back and forth (the caller passes back what it already announced today), which is what nudges use; nudges ask rather than scold (D32).

`suggestGoal` proposes at most one goal from a week with at least 3 days of data, first match wins:

1. Chosen for you at 60% or more, with 20 min of feed time a day: a cap 5 points lower, on a 5% step.
2. 15 min or more a day after bedtime: an allowance of half that, on a 5-minute step.
3. A platform at 45 min or more a day: a budget of 80% of it, on a 15-minute step (at least 15 min).
4. An active share under 30%, with an hour a day on screen: a floor 5 points higher.

Each suggestion comes with a neutral reason about last week, never a judgement.

## 7. Limits

- **On screen, not seen.** Attended time means a visible, focused tab with recent input or playing video. It cannot tell whether you were looking.
- **Modes are inferred.** Writing is keystrokes in an editable field; deep reading is a long page read at a reading pace; learning is a site category. A long chat in a doc editor counts as writing, and a skimmed article that holds focus may count as reading.
- **Categories come from lists.** Site and app categories come from bundled lists and page signals, and some sites do several things.
- **Sources come from the page.** If a platform changes its labels, more time becomes `unknown` and drops out of chosen for you until the adapter is updated.
- **Creator mix is approximate over weeks,** because each day keeps its top 50 creators only.
- **Switches miss tab changes within a site** in the same mode.
- **Desktop modes are defaults per app.**
- **Your own baseline only.** There are no population norms, so a number says how this week compares with your recent weeks, not whether it is typical.
- **Behaviour, not outcomes.** None of these numbers measures learning, wellbeing or attention. They describe how time was spent.
