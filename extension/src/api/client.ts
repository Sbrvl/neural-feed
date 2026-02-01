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
    readonly requestId?: string,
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

  async function request<T>(path: string, schema: z.ZodType<T>, init: RequestInit): Promise<T> {
    let response: Response;
    try {
      response = await doFetch(base + path, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : String(cause);
      throw new ApiError('network', `Could not reach ${base}: ${reason}`);
    }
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
    analyze: ({ clipId, video }) => {
      const form = new FormData();
      form.append('clip', video, `${clipId}.webm`);
      form.append('clip_id', clipId);
      return request('/v1/analyze', analysisResultSchema, {
        method: 'POST',
        headers: { Authorization: `Bearer ${options.apiKey}` },
        body: form,
      });
    },
  };
}

function httpError(response: Response, body: unknown): ApiError {
  const parsed = errorBodySchema.safeParse(body);
  const message = parsed.success
    ? parsed.data.error.message
    : `Server answered ${response.status} ${response.statusText}`.trim();
  return new ApiError(
    'http',
    message,
    response.status,
    parseRetryAfter(response.headers.get('Retry-After')),
    parsed.success ? parsed.data.error.request_id : undefined,
  );
}
