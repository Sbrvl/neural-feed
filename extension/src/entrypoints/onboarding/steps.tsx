import { ServerFields } from '../../ui/ServerFields';
import type { SetupChoice } from '../../ui/setup';

export function WhatItShows() {
  return (
    <>
      <h1>What NeuralFeed shows</h1>
      <p className="lead">
        A research model, Meta&apos;s TRIBE v2, predicts how an average brain responds to a video.
        NeuralFeed runs it on the short clips you watch and compares each session with your usual.
      </p>
      <ul className="facts">
        <li>It predicts an average brain&apos;s response, not yours. Nothing reads your brain.</li>
        <li>It is an estimate for curiosity, not a measurement or a diagnosis.</li>
      </ul>
    </>
  );
}

const SENT = [
  'The video and audio of the tab you start a session in.',
  'Only while a session runs. It stops after 20 minutes, when you leave the site, or when you close the tab.',
  'Sent only to the server you choose. Demo mode sends nothing.',
  'Results stay in this browser.',
  'No accounts. No analytics.',
];

export function WhatLeaves({
  consent,
  onConsent,
}: {
  consent: boolean;
  onConsent: (consent: boolean) => void;
}) {
  return (
    <>
      <h1>What leaves your browser</h1>
      <ul className="facts">
        {SENT.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <label className="consent">
        <input
          type="checkbox"
          checked={consent}
          onChange={(event) => {
            onConsent(event.target.checked);
          }}
        />
        I understand what is recorded, when, and where it goes.
      </label>
    </>
  );
}

export function HowToRun({
  choice,
  onChange,
}: {
  choice: SetupChoice;
  onChange: (patch: Partial<SetupChoice>) => void;
}) {
  return (
    <>
      <h1>Choose how to run it</h1>
      <div className="choices" role="radiogroup" aria-label="How sessions run">
        <label className="choice">
          <input
            type="radio"
            name="mode"
            checked={choice.mode === 'demo'}
            onChange={() => {
              onChange({ mode: 'demo' });
            }}
          />
          <span>
            <strong>Demo mode</strong>
            <span>No server needed. Sessions get bundled sample results.</span>
          </span>
        </label>
        <label className="choice">
          <input
            type="radio"
            name="mode"
            checked={choice.mode === 'server'}
            onChange={() => {
              onChange({ mode: 'server' });
            }}
          />
          <span>
            <strong>Use my server</strong>
            <span>A NeuralFeed service you run. Real model predictions.</span>
          </span>
        </label>
      </div>
      {choice.mode === 'server' && (
        <ServerFields serverUrl={choice.serverUrl} apiKey={choice.apiKey} onChange={onChange} />
      )}
    </>
  );
}
