import { storage } from '@wxt-dev/storage';
import { z } from 'zod';

export type Mode = 'demo' | 'server';

export const modeSetting = storage.defineItem<Mode>('local:mode', { fallback: 'demo' });
export const serverUrlSetting = storage.defineItem<string>('local:serverUrl', { fallback: '' });
/** Kept in local storage only: never synced to other browsers. */
export const apiKeySetting = storage.defineItem<string>('local:apiKey', { fallback: '' });
export const consentAcceptedAtSetting = storage.defineItem<number | null>(
  'local:consentAcceptedAt',
  {
    fallback: null,
  },
);
export const onboardingDoneSetting = storage.defineItem<boolean>('local:onboardingDone', {
  fallback: false,
});

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

export const serverUrlSchema = z
  .string()
  .trim()
  .transform((value, ctx) => {
    const url = URL.parse(value);
    const secure = url?.protocol === 'https:';
    const local = url?.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname);
    if (!url || !(secure || local) || url.username || url.password) {
      ctx.addIssue({
        code: 'custom',
        message:
          'Use an https:// address, or http://localhost or http://127.0.0.1 for a local server.',
      });
      return z.NEVER;
    }
    // People paste the API base (".../v1"); the client adds /v1 itself.
    return url.origin + url.pathname.replace(/\/+$/, '').replace(/\/v1$/, '');
  });

export const serverSettingsSchema = z.object({
  serverUrl: serverUrlSchema,
  /** Empty when the server needs no key (a local mock server, for example). */
  apiKey: z.string().trim(),
});

export type Connection = { mode: 'demo' } | { mode: 'server'; serverUrl: string; apiKey: string };

export class SettingsError extends Error {
  override readonly name = 'SettingsError';
}

/** Reads and validates the configured connection; throws SettingsError when it is unusable. */
export async function loadConnection(): Promise<Connection> {
  const [mode, serverUrl, apiKey, consentAcceptedAt] = await Promise.all([
    modeSetting.getValue(),
    serverUrlSetting.getValue(),
    apiKeySetting.getValue(),
    consentAcceptedAtSetting.getValue(),
  ]);
  if (mode === 'demo') return { mode };
  if (consentAcceptedAt === null) {
    throw new SettingsError('Accept what is sent to your server before using it.');
  }
  const parsed = serverSettingsSchema.safeParse({ serverUrl, apiKey });
  if (!parsed.success) {
    throw new SettingsError(parsed.error.issues.map((issue) => issue.message).join(' '));
  }
  return { mode, ...parsed.data };
}

/** Match pattern for the single server origin; ports are covered by the host pattern. */
export function originPattern(serverUrl: string): string {
  const url = new URL(serverUrl);
  return `${url.protocol}//${url.hostname}/*`;
}
