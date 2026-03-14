import { ApiError, createApiClient } from '../api/client';
import type { ServerInfo } from '../api/schema';
import { originPattern, serverSettingsSchema } from '../settings';

/** A successful check proves the server answers the contract and accepts the key. */
export type ConnectionCheck =
  | { ok: true; serverUrl: string; apiKey: string; info: ServerInfo }
  | { ok: false; message: string };

/**
 * Validates the server settings, asks for host permission on that one origin and calls
 * /v1/info. Must run from a click handler: permissions.request needs the user gesture, so it
 * is the first await.
 */
export async function checkServer(input: {
  serverUrl: string;
  apiKey: string;
}): Promise<ConnectionCheck> {
  const parsed = serverSettingsSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues.map((issue) => issue.message).join(' ') };
  }
  const { serverUrl, apiKey } = parsed.data;
  const granted = await browser.permissions.request({ origins: [originPattern(serverUrl)] });
  if (!granted) {
    return { ok: false, message: 'NeuralFeed needs permission to reach this server.' };
  }
  try {
    const client = createApiClient({ serverUrl, apiKey, timeoutMs: 15_000 });
    const info = await client.info();
    if (!(await client.checkKey())) {
      return {
        ok: false,
        message: apiKey ? 'The server rejected this API key.' : 'This server needs an API key.',
      };
    }
    return { ok: true, serverUrl, apiKey, info };
  } catch (error) {
    if (error instanceof ApiError) return { ok: false, message: error.message };
    throw error;
  }
}
