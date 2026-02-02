import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { checkServer } from './server-connection';

const INFO = {
  api_version: '1',
  scoring_version: '2.0.0',
  backend: 'mock',
  modalities: ['audiovisual'],
  max_upload_mb: 25,
  max_duration_s: 90,
  accepted_media_types: ['video/webm'],
};

function serverAnswering(keyStatus: number) {
  const fetchMock = vi.fn<typeof fetch>((input) =>
    Promise.resolve(
      (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url).endsWith(
        '/v1/info',
      )
        ? new Response(JSON.stringify(INFO))
        : new Response(keyStatus === 204 ? null : '{}', { status: keyStatus }),
    ),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

beforeEach(() => {
  fakeBrowser.reset();
  // The fake browser types request() as returning nothing; Chrome resolves whether it was granted.
  vi.spyOn(fakeBrowser.permissions, 'request').mockResolvedValue(true as never);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('checkServer', () => {
  it('fails setup when the server rejects the key', async () => {
    serverAnswering(401);
    await expect(
      checkServer({ serverUrl: 'http://localhost:8000', apiKey: 'wrong-key' }),
    ).resolves.toEqual({ ok: false, message: 'The server rejected this API key.' });
  });

  it('asks for a key only when the server needs one', async () => {
    serverAnswering(401);
    await expect(checkServer({ serverUrl: 'http://localhost:8000', apiKey: '' })).resolves.toEqual({
      ok: false,
      message: 'This server needs an API key.',
    });
    serverAnswering(204);
    await expect(
      checkServer({ serverUrl: 'http://localhost:8000/v1', apiKey: '' }),
    ).resolves.toMatchObject({ ok: true, serverUrl: 'http://localhost:8000', apiKey: '' });
  });
});
