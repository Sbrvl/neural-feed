import { describe, expect, it, vi } from 'vitest';
import { DEMO_RESULTS } from '../demo/fixtures';
import { ApiError, createApiClient, parseRetryAfter } from './client';

const SERVER = 'https://nf.example.test/';

function respond(status: number, body: unknown, headers: Record<string, string> = {}) {
  return vi
    .fn<typeof fetch>()
    .mockResolvedValue(new Response(JSON.stringify(body), { status, headers }));
}

async function failure(promise: Promise<unknown>): Promise<ApiError> {
  const error: unknown = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  if (!(error instanceof ApiError)) throw new Error(`Expected an ApiError, got ${String(error)}`);
  return error;
}

const INFO = {
  api_version: '1',
  scoring_version: '2.0.0',
  backend: 'mock',
  modalities: ['audiovisual', 'audio'],
  max_upload_mb: 25,
  max_duration_s: 90,
  accepted_media_types: ['video/webm'],
};

const video = new Blob(['webm'], { type: 'video/webm' });
const clipId = '0b7a8f0e-3c1d-4a51-9a0e-2f4d6c8b1a2e';

describe('api client', () => {
  it('posts the clip with Bearer auth and returns the validated result', async () => {
    const result = { ...DEMO_RESULTS[0], clip_id: clipId };
    const fetchMock = respond(200, result);
    const client = createApiClient({ serverUrl: SERVER, apiKey: 'k1', fetch: fetchMock });

    await expect(client.analyze({ clipId, video })).resolves.toEqual(result);

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('https://nf.example.test/v1/analyze');
    expect(init?.headers).toEqual({ Authorization: 'Bearer k1' });
    const form = init?.body as FormData;
    expect(form.get('clip_id')).toBe(clipId);
    expect(form.get('clip')).toBeInstanceOf(Blob);
  });

  it('validates /v1/info and sends no credentials to it', async () => {
    const fetchMock = respond(200, INFO);
    const client = createApiClient({ serverUrl: SERVER, apiKey: 'k1', fetch: fetchMock });
    await expect(client.info()).resolves.toMatchObject({ backend: 'mock' });
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toBeUndefined();
  });

  it('rejects a response that does not match the contract', async () => {
    const client = createApiClient({
      serverUrl: SERVER,
      apiKey: 'k',
      fetch: respond(200, { ...INFO, backend: 'gpu' }),
    });
    const error = await failure(client.info());
    expect(error.kind).toBe('invalid_response');
    expect(error.retryable).toBe(false);
  });

  it('turns the error body into a typed error with Retry-After', async () => {
    const body = { error: { code: 'busy', message: 'Queue is full', request_id: 'r-1' } };
    const client = createApiClient({
      serverUrl: SERVER,
      apiKey: 'k',
      fetch: respond(503, body, { 'Retry-After': '7' }),
    });
    const error = await failure(client.analyze({ clipId, video }));
    expect(error).toMatchObject({
      kind: 'http',
      status: 503,
      message: 'Queue is full (request r-1)',
      retryAfterMs: 7000,
    });
    expect(error.retryable).toBe(true);
  });

  it('treats 401 as final and unreachable servers as retryable', async () => {
    const denied = createApiClient({ serverUrl: SERVER, apiKey: 'k', fetch: respond(401, {}) });
    expect((await failure(denied.analyze({ clipId, video }))).retryable).toBe(false);

    const offline = createApiClient({
      serverUrl: SERVER,
      apiKey: 'k',
      fetch: vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Failed to fetch')),
    });
    const error = await failure(offline.analyze({ clipId, video }));
    expect(error.kind).toBe('network');
    expect(error.retryable).toBe(true);
    expect(error.message).toBe('No server answered at https://nf.example.test. Is it running?');
  });

  it('says when the server took too long instead of showing the raw abort', async () => {
    const slow = createApiClient({
      serverUrl: SERVER,
      apiKey: 'k',
      timeoutMs: 15_000,
      fetch: vi
        .fn<typeof fetch>()
        .mockRejectedValue(new DOMException('signal timed out', 'TimeoutError')),
    });
    expect((await failure(slow.info())).message).toBe(
      'https://nf.example.test did not answer within 15 s.',
    );
  });

  it('checks the key on /v1/auth-check: 204 means accepted, 401 means rejected', async () => {
    const accepted = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
    const good = createApiClient({ serverUrl: SERVER, apiKey: 'k1', fetch: accepted });
    await expect(good.checkKey()).resolves.toBe(true);
    expect(String(accepted.mock.calls[0]?.[0])).toMatch(/[^/]\/v1\/auth-check$/);
    expect(accepted.mock.calls[0]?.[1]).toMatchObject({
      method: 'GET',
      headers: { Authorization: 'Bearer k1' },
    });
    const bad = createApiClient({ serverUrl: SERVER, apiKey: 'wrong', fetch: respond(401, {}) });
    await expect(bad.checkKey()).resolves.toBe(false);
  });

  it('sends no Authorization header when no key is set', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
    await createApiClient({ serverUrl: SERVER, apiKey: '', fetch: fetchMock }).checkKey();
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toEqual({});
  });
});

describe('parseRetryAfter', () => {
  it('reads seconds and HTTP dates', () => {
    expect(parseRetryAfter('3')).toBe(3000);
    expect(parseRetryAfter('Thu, 01 Jan 2026 00:00:10 GMT', Date.UTC(2026, 0, 1))).toBe(10_000);
    expect(parseRetryAfter(null)).toBeUndefined();
    expect(parseRetryAfter('soon')).toBeUndefined();
  });
});
