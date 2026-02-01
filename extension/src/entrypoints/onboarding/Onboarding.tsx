import { useEffect, useState } from 'react';
import { onboardingDoneSetting } from '../../settings';
import { Notice } from '../../ui/Notice';
import { loadSetup, saveSetup } from '../../ui/setup';
import type { SetupChoice, SetupOutcome } from '../../ui/setup';
import { ShortcutHint } from '../../ui/ShortcutHint';
import { HowToRun, WhatItShows, WhatLeaves } from './steps';
import './onboarding.css';

const STEPS = 3;

/** Board: Duolingo (the last screen always says what to do next). */
function Done({ message }: { message: string }) {
  return (
    <>
      <h1>You are set</h1>
      <p className="lead">{message}</p>
      <p className="lead">
        Open Instagram, TikTok or YouTube Shorts and press <ShortcutHint />, or use the toolbar
        button.
      </p>
      <div className="done-actions">
        <button
          className="button button-primary"
          onClick={() => {
            location.assign(browser.runtime.getURL('/dashboard.html'));
          }}
        >
          Open dashboard
        </button>
        <button
          className="button"
          onClick={() => {
            window.close();
          }}
        >
          Close
        </button>
      </div>
      <p className="hint">
        Change how sessions run at any time in{' '}
        <button className="link-button" onClick={() => void browser.runtime.openOptionsPage()}>
          Options
        </button>
        .
      </p>
    </>
  );
}

export function Onboarding() {
  const [step, setStep] = useState(0);
  const [choice, setChoice] = useState<SetupChoice>();
  const [outcome, setOutcome] = useState<SetupOutcome>();
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    void Promise.all([loadSetup(), onboardingDoneSetting.getValue()]).then(([loaded, done]) => {
      // Reopening after setup shows where things stand instead of starting over.
      if (done) setOutcome({ ok: true, message: 'NeuralFeed is already set up.' });
      setChoice({ ...loaded, consent: done && loaded.consent });
    });
  }, []);
  if (!choice) return <main className="onboarding" aria-busy="true" />;

  const update = (patch: Partial<SetupChoice>) => {
    setOutcome(undefined);
    setChoice({ ...choice, ...patch });
  };
  const finish = () => {
    setSaving(true);
    void saveSetup(choice).then((result) => {
      setSaving(false);
      setOutcome(result);
    });
  };
  const done = outcome?.ok === true;
  const needsConsent = step === 1 && !choice.consent;
  const shown = done ? STEPS : step + 1;

  return (
    <main className="onboarding">
      <div
        className="progress"
        role="progressbar"
        aria-label="Setup progress"
        aria-valuemin={1}
        aria-valuemax={STEPS}
        aria-valuenow={shown}
      >
        <span style={{ width: `${String((shown / STEPS) * 100)}%` }} />
      </div>
      <p className="step-count">{done ? 'Done' : `Step ${String(step + 1)} of ${String(STEPS)}`}</p>
      <section className="step" key={done ? 'done' : step}>
        {done ? (
          <Done message={outcome.message} />
        ) : (
          [
            <WhatItShows key="shows" />,
            <WhatLeaves
              key="leaves"
              consent={choice.consent}
              onConsent={(consent) => {
                update({ consent });
              }}
            />,
            <HowToRun key="run" choice={choice} onChange={update} />,
          ][step]
        )}
      </section>
      {outcome && !outcome.ok && <Notice ok={false}>{outcome.message}</Notice>}
      {!done && (
        <nav className="step-nav">
          <button
            className="button button-quiet"
            disabled={step === 0}
            onClick={() => {
              setStep(step - 1);
            }}
          >
            Back
          </button>
          {needsConsent && (
            <p className="hint" id="consent-hint">
              Tick the box above to continue.
            </p>
          )}
          {step < STEPS - 1 ? (
            <button
              className="button button-primary"
              disabled={needsConsent}
              aria-describedby={needsConsent ? 'consent-hint' : undefined}
              onClick={() => {
                setStep(step + 1);
              }}
            >
              Continue
            </button>
          ) : (
            <button className="button button-primary" disabled={saving} onClick={finish}>
              {saving ? 'Saving…' : 'Finish'}
            </button>
          )}
        </nav>
      )}
    </main>
  );
}
