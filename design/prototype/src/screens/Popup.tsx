import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  TODAY,
  TODAY_SPANS,
  TODAY_NOW,
  INTENTIONS,
  PLATFORMS,
  SITE_RULES,
  FOCUS_SESSION_LENGTHS,
  summarise,
  platformById,
  type Intention,
} from "../data";
import { minutes, percent } from "../format";
import { href, isCapture } from "../router";
import { Icon, Mark } from "../icons";
import { Button, Figure, PlatformName, IconButton, Segmented } from "../ui";
import { DayStrip, ModeRing, PlatformRow } from "../charts";

const names = Object.fromEntries(PLATFORMS.map((p) => [p.id, p.name]));

type PopupState = "today" | "focus" | "paused" | "first-day";

/** The toolbar popup at its real 380px width, in four states, with the living icon that opens it. */
export function PopupBoard() {
  return (
    <div className="board">
      <div className="board-head">
        <p className="eyebrow">Popup · 380 px</p>
        <h1 className="board-title">Today, from the toolbar</h1>
      </div>
      <ToolbarDemo />
      <div className="board-row board-row-popups">
        <figure className="board-item">
          <Popup state="today" intention />
          <figcaption>On a feed tab: the intention question shows</figcaption>
        </figure>
        <figure className="board-item">
          <Popup state="focus" />
          <figcaption>During a focus timer</figcaption>
        </figure>
        <figure className="board-item">
          <Popup state="first-day" />
          <figcaption>Day one: the live count</figcaption>
        </figure>
        <figure className="board-item">
          <Popup state="paused" />
          <figcaption>Paused</figcaption>
        </figure>
      </div>
    </div>
  );
}

/**
 * The living icon: today's modes as a ring in the toolbar. Opening the popup unfurls the ring
 * into the day strip; closing folds it back.
 */
function ToolbarDemo() {
  const capture = isCapture();
  const [open, setOpen] = useState(false);
  const reduce = useReducedMotion();
  useEffect(() => {
    if (capture) setOpen(true);
  }, [capture]);
  return (
    <figure className="board-item toolbar-demo">
      <div className="toolbar-mock toolbar-mock-wide">
        <span className="toolbar-mock-url">github.com/neuralfeed/app</span>
        <button
          type="button"
          className="toolbar-ring"
          aria-expanded={open}
          aria-label={`NeuralFeed: ${percent(summarise(TODAY_SPANS).active)} active today in Chrome. Open popup`}
          onClick={() => setOpen((o) => !o)}
        >
          <ModeRing
            spans={TODAY_SPANS}
            size={22}
            stroke={3.5}
            now={TODAY_NOW}
          />
        </button>
      </div>
      <AnimatePresence>
        {open && (
          <motion.div
            className="toolbar-popup"
            initial={
              reduce
                ? { opacity: 0 }
                : {
                    opacity: 0,
                    clipPath: "circle(14px at calc(100% - 22px) 0px)",
                  }
            }
            animate={
              reduce
                ? { opacity: 1 }
                : {
                    opacity: 1,
                    clipPath: "circle(150% at calc(100% - 22px) 0px)",
                  }
            }
            exit={
              reduce
                ? { opacity: 0 }
                : {
                    opacity: 0,
                    clipPath: "circle(14px at calc(100% - 22px) 0px)",
                    transition: { duration: 0.2, ease: [0.55, 0, 1, 0.45] },
                  }
            }
            transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
          >
            <Popup state="today" />
          </motion.div>
        )}
      </AnimatePresence>
      <figcaption>
        The toolbar icon is today’s modes as a ring. Click it: the ring unfurls
        into the popup’s strip.
      </figcaption>
    </figure>
  );
}

export function Popup({
  state,
  intention = false,
}: {
  state: PopupState;
  intention?: boolean;
}) {
  const s = summarise(TODAY_SPANS);
  const [picked, setPicked] = useState<Intention | null>(null);
  const [paused, setPaused] = useState(state === "paused");
  const [focusLen, setFocusLen] = useState<string>("50");
  const [focusing, setFocusing] = useState(state === "focus");
  const tab = platformById(TODAY.activeTab)!;
  const first = state === "first-day";
  return (
    <div className="popup" role="dialog" aria-label="NeuralFeed today">
      <header className="popup-head">
        <span className="brand brand-sm">
          <Mark size={18} />
          <span className="wordmark">NeuralFeed</span>
        </span>
        <span className="popup-date">
          {TODAY.label.replace("Saturday", "Sat")}
        </span>
        <IconButton
          icon="settings"
          label="Settings"
          onClick={() => (window.location.hash = href("/settings").slice(1))}
        />
      </header>

      <p className={`popup-status${paused ? " is-paused" : ""}`}>
        <span className="live-dot" aria-hidden="true" />
        {paused ? "Paused until 19:40" : "Recording · on this device"}
        <Button
          size="sm"
          variant="quiet"
          icon={paused ? "play" : "pause"}
          onClick={() => setPaused((p) => !p)}
        >
          {paused ? "Resume" : "Pause"}
        </Button>
      </p>

      {first ? (
        <section className="popup-first" aria-label="First readout">
          <p className="metric-label">Your first readout</p>
          <p className="popup-first-figure">
            <span className="num">3 of 10 min</span>
          </p>
          <div className="empty-progress" aria-hidden="true">
            <span style={{ width: "32%" }} />
          </div>
          <p className="popup-sub">
            Browse as usual. Today fills in after 10 minutes on screen.
          </p>
        </section>
      ) : (
        <>
          <section className="popup-hero" aria-label="Today so far">
            <p className="metric-label">
              Active share <span className="metric-tag metric-tag-scope">in Chrome</span>
            </p>
            <Figure value={percent(s.active)} size="popup" />
            <p className="popup-sub">
              {minutes(s.total)} on screen · {s.focusBlocks} focus blocks
            </p>
          </section>
          {/* On a feed tab the intention question takes the strip's and the feeds' room, keeping the popup under 560 px. */}
          {!intention && (
            <DayStrip
              spans={TODAY_SPANS}
              now={TODAY_NOW}
              height={28}
              label="Today by mode"
              from={240}
            />
          )}

          <AnimatePresence initial={false}>
            {intention && (
              <motion.section
                className="intention"
                aria-labelledby="intention-q"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              >
                <p id="intention-q" className="intention-q">
                  <PlatformName id={tab.id} name={tab.name} />{" "}
                  <span>
                    {picked
                      ? "Noted. It shows next to this visit later."
                      : "What’s this visit for?"}
                  </span>
                </p>
                <div
                  className="intention-options"
                  role="radiogroup"
                  aria-labelledby="intention-q"
                >
                  {INTENTIONS.map((i) => (
                    <button
                      key={i.id}
                      type="button"
                      role="radio"
                      aria-checked={picked === i.id}
                      className="intention-chip"
                      onClick={() => setPicked(i.id)}
                    >
                      {picked === i.id && <Icon name="check" size={14} />}
                      {i.label}
                    </button>
                  ))}
                </div>
              </motion.section>
            )}
          </AnimatePresence>

          <section
            className="popup-section popup-focus"
            aria-labelledby="focus-pop"
          >
            <div className="popup-section-head">
              <h2 id="focus-pop" className="popup-section-title">
                Focus timer
              </h2>
              <span className="popup-section-meta">
                Blocks {SITE_RULES.filter((r) => r.inFocusSessions).length}{" "}
                sites and Reels
              </span>
            </div>
            {focusing ? (
              <div className="focus-running">
                <span className="focus-running-ring" aria-hidden="true">
                  <svg width="36" height="36" viewBox="0 0 36 36">
                    <circle
                      cx="18"
                      cy="18"
                      r="15"
                      className="counter-track"
                      strokeWidth="3"
                      fill="none"
                    />
                    <circle
                      cx="18"
                      cy="18"
                      r="15"
                      className="counter-progress"
                      strokeWidth="3"
                      fill="none"
                      pathLength={1}
                      strokeDasharray="1"
                      style={{ strokeDashoffset: 0.36 }}
                      transform="rotate(-90 18 18)"
                    />
                  </svg>
                </span>
                <p className="focus-running-text">
                  <strong className="num">18 min left</strong>
                  <span>of 50, until 18:58</span>
                </p>
                <Button
                  size="sm"
                  variant="quiet"
                  onClick={() => setFocusing(false)}
                >
                  End now
                </Button>
              </div>
            ) : (
              <div className="focus-start">
                <Segmented
                  size="sm"
                  label="Focus length"
                  value={focusLen}
                  onChange={setFocusLen}
                  options={FOCUS_SESSION_LENGTHS.map((m) => ({
                    value: String(m),
                    label: m + " min",
                  }))}
                />
                <Button size="sm" onClick={() => setFocusing(true)}>
                  Start
                </Button>
              </div>
            )}
          </section>

          {!intention && (
            <section className="popup-section" aria-labelledby="feeds-today">
              <div className="popup-section-head">
                <h2 id="feeds-today" className="popup-section-title">
                  Feeds
                </h2>
                <span className="popup-section-meta">
                  {minutes(TODAY.feedMinutes)} · {percent(TODAY.chosen)} chosen
                  for you
                </span>
              </div>
              <PlatformRow items={TODAY.byPlatform} names={names} />
            </section>
          )}
        </>
      )}

      <footer className="popup-foot">
        <a
          className="btn btn-secondary btn-md popup-open"
          href={href("/today")}
        >
          Open Today
          <Icon name="arrowRight" />
        </a>
      </footer>
    </div>
  );
}
