import type { z } from 'zod';
import { analysisResultSchema, errorBodySchema, infoSchema } from './schema';
import type { AnalysisResult, ServerInfo } from './schema';

export type ApiErrorKind = 'network' | 'http' | 'invalid_response';

export class ApiError extends Error {
  override readonly name = 'ApiError';

  constructor(
    readonly kind: ApiErrorKind,
    message: string,
    readonly status?: number,
    readonly retryAfterMs?: number,
  ) {
    super(message);
  }

  /** The upload queue retries only these: the server may succeed later. */
  get retryable(): boolean {
    return this.kind === 'network' || this.status === 429 || this.status === 503;
  }
}

export interface ApiClient {
  info(): Promise<ServerInfo>;
  /** Whether the server accepts this key (or needs none), without uploading anything. */
  checkKey(): Promise<boolean>;
  analyze(clip: { clipId: string; video: Blob }): Promise<AnalysisResult>;
}

export interface ClientOptions {
  serverUrl: string;
  apiKey: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

const DEFAULT_TIMEOUT_MS = 5 * 60_000;

export function parseRetryAfter(header: string | null, now = Date.now()): number | undefined {
  if (header === null) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(header);
  return Number.isNaN(date) ? undefined : Math.max(0, date - now);
}

export function createApiClient(options: ClientOptions): ApiClient {
  const base = options.serverUrl.replace(/\/+$/, '');
  const doFetch = options.fetch ?? fetch.bind(globalThis);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  const auth: Record<string, string> = options.apiKey
    ? { Authorization: `Bearer ${options.apiKey}` }
    : {};

  async function send(path: string, init: RequestInit): Promise<Response> {
    try {
      return await doFetch(base + path, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch (cause) {
      const timedOut = cause instanceof DOMException && cause.name === 'TimeoutError';
      throw new ApiError(
        'network',
        timedOut
          ? `${base} did not answer within ${String(Math.round(timeoutMs / 1000))} s.`
          : `No server answered at ${base}. Is it running?`,
      );
    }
  }

  async function request<T>(path: string, schema: z.ZodType<T>, init: RequestInit): Promise<T> {
    const response = await send(path, init);
    const body: unknown = await response.json().catch(() => undefined);
    if (!response.ok) throw httpError(response, body);
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(
        'invalid_response',
        `Unexpected response from ${path}: ${parsed.error.message}`,
      );
    }
    return parsed.data;
  }

  return {
    info: () => request('/v1/info', infoSchema, { method: 'GET' }),
    checkKey: async () => {
      // The key is checked before the body, so an empty upload is refused as the wrong media
      // type (415) when the key is fine, and as unauthorized (401) when it is not.
      const response = await send('/v1/analyze', { method: 'POST', headers: auth });
      if (response.status === 415) return true;
      if (response.status === 401 || response.status === 403) return false;
      throw httpError(response, await response.json().catch(() => undefined));
    },
    analyze: ({ clipId, video }) => {
      const form = new FormData();
      form.append('clip', video, `${clipId}.webm`);
      form.append('clip_id', clipId);
      return request('/v1/analyze', analysisResultSchema, {
        method: 'POST',
        headers: auth,
        body: form,
      });
    },
  };
}

function httpError(response: Response, body: unknown): ApiError {
  const parsed = errorBodySchema.safeParse(body);
  const message = parsed.success
    ? `${parsed.data.error.message} (request ${parsed.data.error.request_id})`
    : `Server answered ${response.status} ${response.statusText}`.trim();
  return new ApiError(
    'http',
    message,
    response.status,
    parseRetryAfter(response.headers.get('Retry-After')),
  );
}
