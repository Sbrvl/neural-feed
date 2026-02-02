import { useEffect, useState } from 'react';
import { loadSetup, saveSetup } from '../../ui/setup';
import type { SetupChoice, SetupOutcome } from '../../ui/setup';
import { HowToRun, WhatItShows, WhatLeaves } from './steps';
import './onboarding.css';

const STEPS = 3;

function Done({ message }: { message: string }) {
  return (
    <>
      <h1>You are set</h1>
      <p className="lead">{message}</p>
      <p className="lead">
        Open Instagram, TikTok or YouTube Shorts and press <kbd className="kbd">Alt</kbd>{' '}
        <kbd className="kbd">Shift</kbd> <kbd className="kbd">R</kbd>, or use the toolbar button.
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
    void loadSetup().then((loaded) => {
      setChoice({ ...loaded, consent: false });
    });
  }, []);
  if (!choice) return <main className="onboarding" aria-busy="true" />;

  const update = (patch: Partial<SetupChoice>) => {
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
  const canContinue = step !== 1 || choice.consent;

  return (
    <main className="onboarding">
      <div
        className="progress"
        role="progressbar"
        aria-valuemin={1}
        aria-valuemax={STEPS}
        aria-valuenow={step + 1}
      >
        <span style={{ width: `${(((done ? STEPS : step) + 1) / (STEPS + 1)) * 100}%` }} />
      </div>
      <p className="step-count mono">{done ? 'Done' : `Step ${step + 1} of ${STEPS}`}</p>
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
      {outcome && !outcome.ok && (
        <p className="notice notice-error" role="alert">
          {outcome.message}
        </p>
      )}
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
          {step < STEPS - 1 ? (
            <button
              className="button button-primary"
              disabled={!canContinue}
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
