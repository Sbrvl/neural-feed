import { useState } from 'react';
import { addDays, dayStart } from '@neuralfeed/core/time';
import { DayStrip, type Range } from '../charts/strips';
import { ModeBar } from '../charts/bars';
import { clockAt, feedDay } from '../charts/daytime';
import { ACTIVE_MODES } from '@neuralfeed/core/constants';
import { clipSpans, MODES, spanMs } from '../modes';
import { duration, durationSpoken, share } from '../format';
import { useData, type DataSource } from '../data';
import { Button } from '../primitives/Button';
import { LockedTile, Tile } from '../primitives/Card';
import { Definition } from '../primitives/Definition';
import { Figure, useTween } from '../primitives/Figure';
import { EmptyState } from '../primitives/States';
import { DEFINITIONS, FEED_INSIGHT_DAY } from '../dashboard/copy';
import { MODE_VERBS } from '../dashboard/labels';
import {
  dayLabel,
  dayNumber,
  feedRollups,
  localTime,
  metrics,
  placeOf,
  coverageOf,
  summarise,
  totals,
  typicalDay,
} from '../dashboard/model';
import {
  CoverageTag,
  FirstWeekArc,
  MoreLink,
  PageHeader,
  SectionHead,
  SpanRow,
} from '../dashboard/parts';
import { Loaded } from '../dashboard/states';
import { href } from '../dashboard/router';

const HOUR = 3_600_000;

export async function loadToday(source: DataSource) {
  const [live, settings] = await Promise.all([source.getTodayLive(), source.getSettings()]);
  // A typical day needs four of the same weekday.
  const earlier = [1, 2, 3, 4].map((w) => addDays(live.day, -7 * w));
  const past = await source.getSpans({ from: earlier[3] ?? live.day, to: earlier[0] ?? live.day });
  const day = feedDay(live.day, settings.timeZone);
  const ghost = typicalDay(
    earlier.flatMap((d) => {
      const spans = past.get(d);
      return spans ? [{ start: dayStart(d, settings.timeZone), spans }] : [];
    }),
    day.start,
    day.end,
  );
  return { live, settings: { ...settings, coverage: coverageOf(live.rollups) }, day, ghost };
}

type TodayData = Awaited<ReturnType<typeof loadToday>>;

export default function TodayScreen() {
  const state = useData('today', loadToday);
  return (
    <Loaded state={state} label="Loading today">
      {(data) => <Today data={data} />}
    </Loaded>
  );
}

function Today({ data }: { data: TodayData }) {
  const { live, settings, day, ghost } = data;
  const tz = settings.timeZone;
  const [range, setRange] = useState<Range | null>(null);
  // Nothing after now: a skewed clock must not draw the future.
  const spans = clipSpans(live.spans, day.start, live.now);
  const whole = summarise(spans);
  const values = metrics(live.rollups);
  const day_ = totals(live.rollups);
  // The day's numbers come from core on the rollups, as on Week; spans draw the strip and read
  // a dragged stretch.
  const dayFigures = {
    byMode: day_.msByMode,
    totalMs: MODES.reduce((a, m) => a + day_.msByMode[m], 0),
    activeMs: ACTIVE_MODES.reduce((a, m) => a + day_.msByMode[m], 0),
    activeShare: values.active_share,
  };
  const picked = range ? summarise(clipSpans(spans, range.from, range.to)) : null;
  const s = picked ?? dayFigures;
  const shown = useTween(Math.round((s.activeShare ?? 0) * 100));
  const dayN = settings.firstDay ? dayNumber(settings.firstDay, live.day) : 1;
  const first = dayN <= 7;
  const feedValues = metrics(feedRollups(live.rollups));
  const clock = clockAt(live.now, tz);
  if (spans.length === 0)
    return (
      <div className="page">
        <PageHeader eyebrow={`${dayLabel(live.day)} · ${clock}`} title="Today" />
        <EmptyState title="Nothing recorded yet today">
          Browse as usual. Today fills in as you go, sorted into modes.
        </EmptyState>
      </div>
    );
  const longest = whole.longest;
  const stripEnd = Math.min(day.end, live.now + HOUR);
  return (
    <div className="page">
      <PageHeader
        eyebrow={
          <>
            {first ? `Your first week · day ${dayN} of 7` : dayLabel(live.day)} ·{' '}
            <span className="clock">{clock}</span>
          </>
        }
        title="Today"
      />

      {first && <FirstWeekArc day={dayN} />}

      <section className="hero hero-today" aria-labelledby="today-sentence">
        <div className="hero-figure">
          <p className="metric-label">
            <span>
              {range
                ? `Active share, ${clockAt(range.from, tz)}–${clockAt(range.to, tz)}`
                : 'Active share'}
            </span>
            {!range && <Definition term="Active share">{DEFINITIONS.active}</Definition>}
            <CoverageTag coverage={settings.coverage} />
          </p>
          <Figure
            value={s.activeShare === null ? '–' : `${Math.round(shown)}%`}
            size="display"
            label={s.activeShare === null ? 'No data' : share(s.activeShare)}
          />
          <p className="hero-caption">
            {duration(s.activeMs)} of {duration(s.totalMs)} on screen
          </p>
        </div>
        <div className="hero-side">
          <p id="today-sentence" className="hero-sentence">
            {picked
              ? `${picked.focus.length ? `${picked.focus.length} focus ${picked.focus.length === 1 ? 'block' : 'blocks'} in this stretch` : 'No focus blocks in this stretch'}, ${share(whole.totalMs ? picked.totalMs / whole.totalMs : 0)} of the day so far.`
              : longest
                ? `Longest stretch: ${duration(spanMs(longest))} ${MODE_VERBS[longest.mode]} ${placeOf(longest)}.`
                : null}
          </p>
        </div>
        <div className="hero-strip">
          {/* Cropped to an hour past now; the rest of the day up to 04:00 is a stub, not empty track. */}
          <DayStrip
            day={day}
            spans={spans}
            now={live.now}
            to={stripEnd}
            height={48}
            label="Today by mode"
            bedtimeMinute={settings.bedtimeMinute}
            ghost={first || ghost.length === 0 ? undefined : ghost}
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
                  onClick={() => {
                    setRange(null);
                  }}
                >
                  Whole day
                </Button>
              ) : (
                <>
                  {!first && ghost.length > 0 && (
                    <>
                      <span className="ghost-key" aria-hidden="true" /> Grey: your typical{' '}
                      {dayLabel(live.day).split(' ')[0]}, from the last four.{' '}
                    </>
                  )}
                  <span className="hero-strip-hint-how">
                    Drag across the strip, or Shift and the arrow keys, to read a stretch.
                  </span>
                </>
              )}
            </p>
            {stripEnd < day.end && (
              <span className="strip-stub clock" aria-label="The day runs on to 04:00">
                → 04:00
              </span>
            )}
          </div>
          <ModeBar msByMode={s.byMode} size="sm" />
        </div>
      </section>

      <section className="tiles tiles-4" aria-label="Today’s numbers">
        <Tile
          label="Focus blocks"
          definition={DEFINITIONS.focus}
          value={values.focus_blocks === null ? '–' : String(values.focus_blocks)}
          note={`${duration(day_.focusBlocks.reduce((a, b) => a + b, 0))} in total`}
          href={href('/week/focus')}
        />
        <Tile
          label="Switches per hour"
          definition={DEFINITIONS.switches}
          value={
            values.switches_per_hour === null ? '–' : String(Math.round(values.switches_per_hour))
          }
          note={
            longest
              ? `Fewest from ${clockAt(longest.start, tz)} to ${clockAt(longest.end, tz)}`
              : undefined
          }
        />
        {first && dayN < FEED_INSIGHT_DAY ? (
          <LockedTile
            label="Chosen for you"
            day={FEED_INSIGHT_DAY}
            note="Arrives with the first feed insight."
          />
        ) : (
          <Tile
            label="Chosen for you"
            tag="Feeds"
            definition={DEFINITIONS.chosen}
            value={feedValues.chosen_for_you === null ? '–' : share(feedValues.chosen_for_you)}
            note={`${duration(feedValues.feed_time ?? 0)} of feeds today`}
            href={href('/feeds')}
          />
        )}
        <Tile
          label="After bedtime"
          definition={DEFINITIONS.bedtime}
          value={values.after_bedtime === null ? '–' : duration(values.after_bedtime)}
          valueLabel={
            values.after_bedtime === null ? 'No data' : durationSpoken(values.after_bedtime)
          }
          note={`Bedtime ${localTime(settings.bedtimeMinute)}`}
        />
      </section>

      <section className="section" aria-labelledby="order-title">
        <SectionHead
          id="order-title"
          title="In order"
          sub={
            settings.coverage === 'mac'
              ? 'Each stretch in one mode, in Chrome or an app. Gaps are time away.'
              : 'Each stretch in one mode. Gaps are time away.'
          }
          action={
            <MoreLink to="/sites">
              {settings.coverage === 'mac' ? 'Sites and apps' : 'Sites'}
            </MoreLink>
          }
        />
        <div className="panel panel-list">
          <ol className="spans">
            {[...spans].reverse().map((sp) => (
              <SpanRow key={`${String(sp.start)}-${sp.site}`} span={sp} timeZone={tz} />
            ))}
          </ol>
        </div>
      </section>
    </div>
  );
}
