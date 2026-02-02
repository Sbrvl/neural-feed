import { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Mark, Icon } from '../icons';
import { Button } from '../ui';
import { GOAL_NUDGE, SCROLL_NUDGES, SCROLL_NUDGE_AFTER } from '../data';
import { percent } from '../format';

/** In-page nudge cards. They ask, never scold (D32), and never cover the page. */
export function NudgeBoard() {
  return (
    <div className="board">
      <div className="board-head">
        <p className="eyebrow">Nudges · opt-in · at most one every 15 minutes</p>
        <h1 className="board-title">Asking, not scolding</h1>
      </div>
      <div className="board-row board-row-nudge">
        <figure className="board-item board-item-wide">
          <FakeFeed>
            <NudgeCard
              title={`${SCROLL_NUDGE_AFTER} minutes so far. Keep going?`}
              body={`${percent(SCROLL_NUDGES.tiktok.chosen)} of it was chosen for you.`}
            />
          </FakeFeed>
          <figcaption>TikTok today at {SCROLL_NUDGES.tiktok.time}: a card in a shadow-DOM overlay, on Instagram, TikTok, YouTube, X and Reddit</figcaption>
        </figure>
        <div className="board-col">
          <figure className="board-item">
            <NudgeCard title={GOAL_NUDGE.title} body={GOAL_NUDGE.body} static />
            <figcaption>Goal crossed: {GOAL_NUDGE.when}</figcaption>
          </figure>
          <figure className="board-item">
            <SystemNotification />
            <figcaption>LinkedIn today at {SCROLL_NUDGES.linkedin.time}: a system notification, never a change to the page</figcaption>
          </figure>
        </div>
      </div>
    </div>
  );
}

function NudgeCard({ title, body, static: isStatic }: { title: string; body: string; static?: boolean }) {
  const [state, setState] = useState<'open' | 'kept' | 'done'>('open');
  const reduce = useReducedMotion();
  return (
    <AnimatePresence>
      {state === 'open' ? (
        <motion.aside
          key="card"
          className={`nudge${isStatic ? ' nudge-static' : ''}`}
          role="status"
          aria-label="NeuralFeed nudge"
          initial={reduce ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 8, transition: { duration: 0.16 } }}
          transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
        >
          <header className="nudge-head">
            <Mark size={16} />
            <span>NeuralFeed</span>
            <button type="button" className="nudge-close" aria-label="Dismiss" onClick={() => setState('kept')}>
              <Icon name="close" size={14} />
            </button>
          </header>
          <p className="nudge-title">{title}</p>
          <p className="nudge-body">{body}</p>
          {/* Two equal answers: same weight, same width, the way out first (D32). */}
          <div className="nudge-actions">
            <Button className="nudge-answer" onClick={() => setState('done')}>
              I’m done
            </Button>
            <Button className="nudge-answer" onClick={() => setState('kept')}>
              Keep going
            </Button>
          </div>
          <button type="button" className="nudge-snooze" onClick={() => setState('kept')}>
            Don’t ask again today
          </button>
        </motion.aside>
      ) : (
        <motion.p key="after" className="nudge-after" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
          {state === 'kept' ? 'Card dismissed. Next one in 15 minutes at the earliest.' : 'Noted. Closing the tab is up to you.'}{' '}
          <button type="button" className="text-btn" onClick={() => setState('open')}>
            Show again
          </button>
        </motion.p>
      )}
    </AnimatePresence>
  );
}

/** A neutral stand-in for a feed page: grey blocks, no platform's real interface. */
function FakeFeed({ children }: { children: React.ReactNode }) {
  return (
    <div className="fakefeed" aria-label="Example feed page">
      <div className="fakefeed-bar" aria-hidden="true">
        <span />
        <span />
        <span />
        <span className="fakefeed-url">tiktok.com/foryou</span>
      </div>
      <div className="fakefeed-body" aria-hidden="true">
        <div className="fakefeed-col">
          {[0, 1].map((i) => (
            <div key={i} className="fakefeed-post">
              <div className="fakefeed-avatar" />
              <div className="fakefeed-lines">
                <span />
                <span />
              </div>
              <div className="fakefeed-media" />
            </div>
          ))}
        </div>
      </div>
      <div className="fakefeed-overlay">{children}</div>
    </div>
  );
}

function SystemNotification() {
  return (
    <div className="sysnote" role="img" aria-label={`System notification: ${SCROLL_NUDGE_AFTER} minutes on LinkedIn so far. Keep going?`}>
      <span className="sysnote-icon">
        <Mark size={28} />
      </span>
      <div className="sysnote-text">
        <p className="sysnote-app">
          NeuralFeed <span>now</span>
        </p>
        <p className="sysnote-title">{SCROLL_NUDGE_AFTER} minutes on LinkedIn so far</p>
        <p className="sysnote-body">Keep going? {percent(SCROLL_NUDGES.linkedin.chosen)} of it was chosen for you.</p>
      </div>
    </div>
  );
}
