import {
  apiKeySetting,
  consentAcceptedAtSetting,
  modeSetting,
  onboardingDoneSetting,
  serverUrlSetting,
} from '../settings';
import type { Mode } from '../settings';
import { checkServer } from './server-connection';

export interface SetupChoice {
  mode: Mode;
  serverUrl: string;
  apiKey: string;
  consent: boolean;
}

export type SetupOutcome = { ok: boolean; message: string };

export async function loadSetup(): Promise<SetupChoice> {
  const [mode, serverUrl, apiKey, consentAcceptedAt] = await Promise.all([
    modeSetting.getValue(),
    serverUrlSetting.getValue(),
    apiKeySetting.getValue(),
    consentAcceptedAtSetting.getValue(),
  ]);
  return { mode, serverUrl, apiKey, consent: consentAcceptedAt !== null };
}

/** Saves the choice; a server is saved only after it answers. Run from a click handler. */
export async function saveSetup(choice: SetupChoice): Promise<SetupOutcome> {
  if (!choice.consent) {
    return { ok: false, message: 'Confirm what is sent, and when, before continuing.' };
  }
  if (choice.mode === 'server') {
    const check = await checkServer(choice);
    if (!check.ok) return check;
    await Promise.all([
      serverUrlSetting.setValue(check.serverUrl),
      apiKeySetting.setValue(check.apiKey),
    ]);
  }
  await Promise.all([
    modeSetting.setValue(choice.mode),
    consentAcceptedAtSetting.setValue((await consentAcceptedAtSetting.getValue()) ?? Date.now()),
    onboardingDoneSetting.setValue(true),
  ]);
  return {
    ok: true,
    message:
      choice.mode === 'demo'
        ? 'Saved. Sessions use bundled sample results; nothing leaves this browser.'
        : 'Saved. Clips go to your server only while a session runs.',
  };
}
