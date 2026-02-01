import { useEffect, useState } from 'react';
import * as RadioGroup from '@radix-ui/react-radio-group';
import { motion, useReducedMotion, LayoutGroup } from 'motion/react';
import { TODAY_SPANS, TODAY_NOW, FEED_NOTE, summarise } from '../data';
import { href, isCapture } from '../router';
import { Icon, Mark } from '../icons';
import { LinkButton, Button, useTween } from '../ui';
import { DayStrip } from '../charts';
import { ScopeCard } from './Settings';
import { PlatformToggles } from './Feeds';
import { CompanionCard } from './Settings';

/** Three screens, under a minute. The card keeps its top edge at 96px on every step. */
export function Onboarding({ step }: { step: number }) {
  const reduce = useReducedMotion();
  const s = Math.min(3, Math.max(1, step));
  return (
    <div className="onboarding">
      <div className="onboarding-card">
        <header className="onboarding-head">
          <span className="brand">
            <Mark />
            <span className="wordmark">NeuralFeed</span>
          </span>
          <ol className="steps" aria-label={`Step ${s} of 3`}>
            {[1, 2, 3].map((i) => (
              <li key={i} className={i <= s ? 'is-done' : undefined} aria-current={i === s ? 'step' : undefined}>
                <span className="visually-hidden">Step {i}</span>
              </li>
            ))}
          </ol>
        </header>
        <motion.div
          key={s}
          initial={reduce ? { opacity: 0 } : { opacity: 0, x: 12 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
        >
          {s === 1 && <StepOne />}
          {s === 2 && <StepTwo />}
          {s === 3 && <StepThree />}
        </motion.div>
      </div>
    </div>
  );
}

/** Show the product, not a description of it: a sample day draws in while its share counts up. */
function StepOne() {
  const [target, setTarget] = useState(0);
  useEffect(() => setTarget(Math.round(summarise(TODAY_SPANS).active * 100)), []);
  const shown = useTween(target, 900);
  return (
    <>
      <h1 className="onboarding-title">See where your day in the browser goes.</h1>
      <p className="onboarding-lede">Your time on screen, sorted into modes like creating, reading and scrolling. It stays on this device.</p>
      <figure className="onboarding-demo" aria-label={`A sample day: ${Math.round(summarise(TODAY_SPANS).active * 100)}% active`}>
        <p className="metric-label">Active share, a sample Saturday</p>
        <p className="figure figure-display" aria-hidden="true">
          <span className="figure-num">{Math.round(shown)}</span>
          <span className="figure-pct">%</span>
        </p>
        <div className="onboarding-demo-strip">
          <DayStrip spans={TODAY_SPANS} now={TODAY_NOW} height={44} label="A sample day by mode" />
        </div>
      </figure>
      <p className="onboarding-private">
        <Icon name="lock" size={14} />
        Kept: site, category, minutes per mode. Never addresses, page text or what you type.
      </p>
      <div className="onboarding-actions">
        <span />
        <LinkButton href={href('/onboarding/2')} variant="primary" iconAfter="arrowRight">
          Continue
        </LinkButton>
      </div>
    </>
  );
}

function StepTwo() {
  // Nothing chosen for you: the scope is the first decision, and Continue waits for it.
  const [scope, setScope] = useState('');
  return (
    <>
      <h1 className="onboarding-title">Choose what to track.</h1>
      <p className="onboarding-lede">Chrome asks you to allow access. You can change this in Settings.</p>
      <RadioGroup.Root className="scope-cards" value={scope} onValueChange={setScope} aria-label="Tracking scope">
        <ScopeCard value="browser" title="Whole browser" body="Every site, for a complete day. Banking, health and adult sites are never tracked." />
        <ScopeCard value="feeds" title="Feeds only" body="Just the feeds you turn on below. Nothing else is read." />
      </RadioGroup.Root>
      <h2 className="onboarding-h2 onboarding-h2-gap">Feeds</h2>
      <p className="onboarding-note">{FEED_NOTE}</p>
      <PlatformToggles compact fresh />
      <div className="onboarding-actions">
        <LinkButton href={href('/onboarding/1')} variant="quiet" icon="chevronLeft">
          Back
        </LinkButton>
        {scope ? (
          <LinkButton href={href('/onboarding/3')} variant="primary" iconAfter="arrowRight">
            Continue
          </LinkButton>
        ) : (
          <span className="onboarding-wait">
            <span className="onboarding-wait-hint">Choose one to continue</span>
            <Button variant="primary" iconAfter="arrowRight" disabled>
              Continue
            </Button>
          </span>
        )}
      </div>
    </>
  );
}

/** Always on (D43): nothing to start. The progress ring settles into the toolbar, where it stays. */
function StepThree() {
  const capture = isCapture();
  const [pinned, setPinned] = useState(capture);
  useEffect(() => {
    if (pinned) return;
    const t = window.setTimeout(() => setPinned(true), 1400);
    return () => window.clearTimeout(t);
  }, [pinned]);
  return (
    <>
      <h1 className="onboarding-title">It runs on its own.</h1>
      <p className="onboarding-lede">Recording runs whenever Chrome is open. There is no timer to start; pause it from the toolbar when you like.</p>
      <LayoutGroup>
        <div className="counter">
          <div className="toolbar-mock" aria-hidden="true">
            <span className="toolbar-mock-url" />
            <span className="toolbar-mock-slot">{pinned && <ProgressRing size={22} stroke={3} layoutId="first-ring" />}</span>
          </div>
          <div className="counter-body" aria-live="polite">
            {!pinned && (
              <span className="counter-ring-slot" aria-hidden="true">
                <ProgressRing size={96} stroke={8} layoutId="first-ring" />
              </span>
            )}
            <div className="counter-text">
              <p className="counter-title">
                Your first readout in <span className="num">7 min</span>
              </p>
              <p className="counter-sub">
                {pinned ? 'The ring in your toolbar fills as you browse, then shows your day.' : 'Pinning the ring to your toolbar.'}
              </p>
            </div>
          </div>
        </div>
      </LayoutGroup>
      <CompanionCard compact />
      <div className="onboarding-actions">
        <LinkButton href={href('/onboarding/2')} variant="quiet" icon="chevronLeft">
          Back
        </LinkButton>
        <Button variant="primary" onClick={() => (window.location.hash = href('/today?state=first-week').slice(1))}>
          Open Today
        </Button>
      </div>
    </>
  );
}

function ProgressRing({ size, stroke, layoutId }: { size: number; stroke: number; layoutId: string }) {
  const r = (size - stroke) / 2;
  return (
    <motion.svg layoutId={layoutId} width={size} height={size} viewBox={`0 0 ${size} ${size}`} transition={{ duration: 0.56, ease: [0.22, 1, 0.36, 1] }}>
      <circle cx={size / 2} cy={size / 2} r={r} className="counter-track" strokeWidth={stroke} fill="none" />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        className="counter-progress"
        strokeWidth={stroke}
        fill="none"
        pathLength={1}
        strokeDasharray="1"
        style={{ strokeDashoffset: 1 - 0.32 }}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
    </motion.svg>
  );
}
