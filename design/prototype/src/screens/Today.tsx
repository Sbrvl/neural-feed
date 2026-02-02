import { useState } from "react";
import {
  TODAY_NOW,
  TODAY,
  TYPICAL_DAY,
  FIRST_WEEK_ARC,
  FIRST_WEEK,
  MODES,
  summarise,
  placeOf,
  modeColor,
  modeLabel,
  modeVerb,
  intentionLabel,
  PLATFORMS,
  type Span,
} from "../data";
import { minutes, percent } from "../format";
import { Figure, Definition, Button, useTween } from "../ui";
import { DayStrip, ModeBar, type Range } from "../charts";
import { SiteIcon, AppTile, appIdFor } from "../logos";
import { useScopeData } from "../scope";
import { Icon } from "../icons";
import {
  PageHeader,
  SectionHead,
  Tile,
  DEFINITIONS,
  MoreLink,
  ScopeTag,
} from "./shared";

export const clock = (m: number) => {
  const h = (Math.floor(m / 60) + 4) % 24;
  return String(h).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
};

/** The spans cut to a range of the day, for the scrubbed readout. */
const clip = (spans: Span[], r: Range | null): Span[] =>
  r
    ? spans
        .filter((s) => s.end > r.from && s.start < r.to)
        .map((s) => ({
          ...s,
          start: Math.max(s.start, r.from),
          end: Math.min(s.end, r.to),
        }))
    : spans;

export function TodayView({ state }: { state?: string }) {
  const first = state === "first-week";
  const { scope, todaySpans: spans, todaySwitches } = useScopeData();
  // Day 3 of the first week: the feed insight arrives on day 5, so its tile waits until then.
  const feedsOpen = !first || FIRST_WEEK.day >= FEED_INSIGHT_DAY;
  const [range, setRange] = useState<Range | null>(null);
  const s = summarise(clip(spans, range));
  const whole = summarise(spans);
  const shown = useTween(Math.round(s.active * 100));
  const longest = whole.longest!;
  return (
    <div className="page">
      <PageHeader
        eyebrow={
          <>
            {first ? "Your first week · day 3 of 7" : TODAY.label} ·{" "}
            <span className="clock">{TODAY.time}</span>
          </>
        }
        title="Today"
      />

      {first && <FirstWeekArc day={3} />}

      <section className="hero hero-today" aria-labelledby="today-sentence">
        <div className="hero-figure">
          <p className="metric-label">
            <span>
              {range
                ? `Active share, ${clock(range.from)}–${clock(range.to)}`
                : "Active share"}
            </span>
            {!range && (
              <Definition term="Active share">{DEFINITIONS.active}</Definition>
            )}
            <ScopeTag />
          </p>
          <Figure
            value={Math.round(shown) + "%"}
            size="display"
            label={percent(s.active)}
          />
          <p className="hero-caption">
            {minutes(s.activeMinutes)} of {minutes(s.total)} on screen
          </p>
        </div>
        <div className="hero-side">
          <p id="today-sentence" className="hero-sentence">
            {range
              ? `${s.focusBlocks ? `${s.focusBlocks} focus ${s.focusBlocks === 1 ? "block" : "blocks"} in this stretch` : "No focus blocks in this stretch"}, ${percent(whole.total ? s.total / whole.total : 0)} of the day so far.`
              : `Longest stretch: ${minutes(longest.end - longest.start)} ${modeVerb[longest.mode]} ${placeOf(longest)}.`}
          </p>
        </div>
        <div className="hero-strip">
          {/* The shared crop: an hour past now or past bedtime, whichever is later; the rest of the day up to 04:00 is a stub, not empty track. */}
          <DayStrip
            spans={spans}
            now={TODAY_NOW}
            height={48}
            label="Today by mode"
            ghost={first ? undefined : TYPICAL_DAY}
            range={range}
            onRange={setRange}
          />
          <div className="hero-strip-foot">
            <p className="hero-strip-hint">
              {range ? (
                <Button
                  size="sm"
                  variant="quiet"
                  icon="close"
                  onClick={() => setRange(null)}
                >
                  Whole day
                </Button>
              ) : (
                <>
                  {!first && (
                    <>
                      <span className="hint-item">
                        <span className="ghost-key" aria-hidden="true" /> Grey:
                        typical day ·
                      </span>{" "}
                    </>
                  )}
                  <span className="hint-item">
                    Dotted: bedtime 23:00{" "}
                    <Definition term="Reading the strip">
                      {first
                        ? ""
                        : "The grey behind the strip is your typical Saturday, from the last four. "}
                      Drag across the strip, or press Shift and the arrow keys,
                      to read one stretch of the day.
                    </Definition>
                  </span>
                </>
              )}
            </p>
            <span
              className="strip-stub clock"
              aria-label="The day runs on to 04:00"
            >
              → 04:00
            </span>
          </div>
          <ModeBar minutesByMode={s.mm} size="sm" />
        </div>
      </section>

      <section className="tiles tiles-4" aria-label="Today’s numbers">
        <Tile
          label="Focus blocks"
          def={DEFINITIONS.focus}
          value={String(whole.focusBlocks)}
          note={
            whole.focusMinutes === whole.activeMinutes
              ? `Longest ${minutes(whole.longestFocus)}`
              : `${minutes(whole.focusMinutes)} in blocks`
          }
        />
        <Tile
          label="Switches per hour"
          def={DEFINITIONS.switches}
          value={String(todaySwitches)}
          note={`Fewest from ${clock(longest.start)} to ${clock(longest.end)}`}
        />
        {feedsOpen ? (
          <Tile
            label="Chosen for you"
            tag="Feeds"
            def={DEFINITIONS.chosen}
            value={percent(TODAY.chosen)}
            note={minutes(TODAY.feedMinutes) + " of feeds today"}
          />
        ) : (
          <LockedTile label="Chosen for you" day={FEED_INSIGHT_DAY} />
        )}
        <Tile
          label="After bedtime"
          def={DEFINITIONS.bedtime}
          value={minutes(TODAY.afterBedtime)}
          note="Bedtime 23:00"
        />
      </section>

      <section className="section" aria-labelledby="order-title">
        <SectionHead
          id="order-title"
          title="In order"
          sub={
            scope === "mac"
              ? "Each stretch in one mode, in Chrome or an app. Gaps are time away."
              : "Each stretch in one mode. Gaps are time away."
          }
          action={
            <MoreLink to="/sites">
              {scope === "mac" ? "Sites and apps" : "Sites"}
            </MoreLink>
          }
        />
        <div className="panel panel-list">
          <ol className="spans">
            {[...spans].reverse().map((sp, i) => (
              <SpanRow
                key={i}
                span={sp}
                focusTag={focusTagFor(sp, whole.focus, spans)}
              />
            ))}
          </ol>
        </div>
      </section>
    </div>
  );
}

/** The first-week day the feed insight arrives, from the arc shown in onboarding and on Today. */
export const FEED_INSIGHT_DAY = FIRST_WEEK_ARC.find(
  (a) => a.title === "First feed insight",
)!.day;

/** A tile whose figure hasn't arrived yet in the first week: it says when, not a blank. */
export function LockedTile({ label, day }: { label: string; day: number }) {
  return (
    <div className="tile tile-locked">
      <p className="metric-label">
        <span>{label}</span>
      </p>
      <p className="tile-locked-value">Day {day}</p>
      <p className="tile-note">Arrives with the first feed insight.</p>
    </div>
  );
}

/**
 * Week one sets expectations instead of streaks: what arrives on which day. Nothing to keep up,
 * nothing lost by missing a day.
 */
export function FirstWeekArc({ day }: { day: number }) {
  return (
    <section className="arc" aria-labelledby="arc-title">
      <div className="arc-head">
        <h2 id="arc-title" className="arc-title">
          Your first week
        </h2>
        <p className="arc-sub">
          Each day adds one thing. There is nothing to keep up.
        </p>
      </div>
      <ol className="arc-steps">
        {FIRST_WEEK_ARC.map((s) => {
          const st = s.day < day ? "done" : s.day === day ? "now" : "next";
          return (
            <li
              key={s.day}
              className={`arc-step is-${st}`}
              aria-current={st === "now" ? "step" : undefined}
            >
              <span className="arc-dot" aria-hidden="true">
                {st === "done" && <Icon name="check" size={12} />}
              </span>
              <span className="arc-day">Day {s.day}</span>
              <span className="arc-step-title">{s.title}</span>
              <span className="arc-step-body">{s.body}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/**
 * A focus block can run across rows (Xcode then figma.com, same mode, no gap), so it is
 * badged once, on its latest row, which comes first in a newest-first list. That row gives
 * the block's whole length when the block spans more than one row.
 */
function focusTagFor(
  span: Span,
  blocks: { start: number; end: number }[],
  spans: Span[],
): string | null {
  const block = blocks.find((b) => span.start >= b.start && span.end <= b.end);
  if (!block || span.end !== block.end) return null;
  const rows = spans.filter(
    (s) => s.start >= block.start && s.end <= block.end,
  ).length;
  return rows > 1
    ? `Focus block · ${minutes(block.end - block.start)}`
    : "Focus block";
}

export function SpanRow({
  span,
  hideFocusTag = false,
  focusTag,
}: {
  span: Span;
  hideFocusTag?: boolean;
  focusTag?: string | null;
}) {
  const len = span.end - span.start;
  const tag =
    focusTag !== undefined
      ? focusTag
      : len >= 25 && MODES.find((m) => m.id === span.mode)?.active
        ? "Focus block"
        : null;
  const feed = PLATFORMS.find((p) => span.site === p.host);
  return (
    <li className="span-row">
      {span.site.includes(".") ? (
        <SiteIcon domain={span.site} size={24} />
      ) : (
        <AppTile id={appIdFor(span.site)} name={span.site} size={24} />
      )}
      <span className="span-line1">
        <span className="span-site">{span.site}</span>
        <span className="span-len num">{minutes(len)}</span>
      </span>
      <span className="span-line2">
        <span className="span-mode">
          <span
            className="swatch"
            style={{ background: modeColor(span.mode) }}
          />
          {modeLabel(span.mode)}
        </span>
        <span className="span-time clock">
          {clock(span.start)}–{clock(span.end)}
        </span>
        {feed && span.mode === "scroll" && !span.intention && (
          <span className="span-tag">Feed</span>
        )}
        {tag && !hideFocusTag && (
          <span className="span-tag span-tag-focus">{tag}</span>
        )}
        {span.intention && (
          <span className="span-intent">
            Came to {intentionLabel(span.intention).toLowerCase()} · stayed{" "}
            {minutes(len)}
          </span>
        )}
      </span>
    </li>
  );
}
