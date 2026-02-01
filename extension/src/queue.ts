import { ApiError } from './api/client';
import type { ApiErrorKind } from './api/client';
import type { AnalysisResult } from './api/schema';
import type { Database, PendingUpload } from './storage/db';

export interface UploadStore {
  all(): Promise<PendingUpload[]>;
  put(upload: PendingUpload): Promise<void>;
  remove(clipId: string): Promise<void>;
}

export function idbUploadStore(db: Database): UploadStore {
  return {
    all: () => db.getAll('uploads'),
    put: async (upload) => {
      await db.put('uploads', upload);
    },
    remove: (clipId) => db.delete('uploads', clipId),
  };
}

export interface UploadFailure {
  kind: ApiErrorKind | 'dropped' | 'client';
  message: string;
  status?: number;
}

export type UploadOutcome =
  { ok: true; result: AnalysisResult } | { ok: false; error: UploadFailure };

export interface QueueOptions {
  store: UploadStore;
  analyze(upload: PendingUpload): Promise<AnalysisResult>;
  onSettled(upload: PendingUpload, outcome: UploadOutcome, pending: number): void;
  maxDepth?: number;
  /** How long a clip is retried, counted from when it was queued. */
  maxRetryMs?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  random?: () => number;
  now?: () => number;
}

/** Full-jitter exponential backoff; a server-sent Retry-After wins, up to the same cap. */
export function backoffDelay(
  attempt: number,
  retryAfterMs: number | undefined,
  {
    baseDelayMs,
    maxDelayMs,
    random,
  }: { baseDelayMs: number; maxDelayMs: number; random: () => number },
): number {
  if (retryAfterMs !== undefined) return Math.min(retryAfterMs, maxDelayMs);
  return Math.round(random() * Math.min(maxDelayMs, baseDelayMs * 2 ** attempt));
}

/**
 * Persisted queue of recorded clips waiting for analysis. Uploads run one at a time, oldest
 * first. Only network errors, 429 and 503 are retried; anything else settles as a failure.
 */
export class UploadQueue {
  private readonly opts: Required<QueueOptions>;
  private inFlight: string | null = null;
  private draining: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(options: QueueOptions) {
    this.opts = {
      maxDepth: 5,
      // Long enough for a sleeping Hugging Face Space or a restarted server to come back.
      maxRetryMs: 10 * 60_000,
      baseDelayMs: 2_000,
      maxDelayMs: 60_000,
      random: Math.random,
      now: Date.now,
      ...options,
    };
  }

  async size(): Promise<number> {
    return (await this.opts.store.all()).length;
  }

  async enqueue(upload: Omit<PendingUpload, 'attempts' | 'notBefore' | 'queuedAt'>): Promise<void> {
    const waiting = (await this.opts.store.all())
      .filter((u) => u.clipId !== this.inFlight)
      .sort(byAge);
    const overflow = waiting.length + (this.inFlight ? 1 : 0) - this.opts.maxDepth + 1;
    for (const dropped of waiting.slice(0, Math.max(0, overflow))) {
      // The drain may have picked this clip up while an earlier removal was awaited.
      if (dropped.clipId === this.inFlight) continue;
      await this.opts.store.remove(dropped.clipId);
      this.settle(dropped, {
        ok: false,
        error: { kind: 'dropped', message: 'Skipped: too many clips were waiting for the server.' },
      });
    }
    const now = this.opts.now();
    await this.opts.store.put({ ...upload, attempts: 0, notBefore: now, queuedAt: now });
    void this.drain();
  }

  /** Processes every upload that is due; schedules itself for the next one that is not. */
  drain(): Promise<void> {
    this.draining ??= this.runDue().finally(() => {
      this.draining = null;
    });
    return this.draining;
  }

  private async runDue(): Promise<void> {
    for (;;) {
      const pending = await this.purgeExpired((await this.opts.store.all()).sort(byAge));
      const due = pending.find((u) => u.notBefore <= this.opts.now());
      if (!due) {
        this.schedule(pending);
        return;
      }
      await this.attempt(due);
    }
  }

  /** Clips whose retry window ran out while nothing was uploading (e.g. Chrome was closed). */
  private async purgeExpired(pending: PendingUpload[]): Promise<PendingUpload[]> {
    const live: PendingUpload[] = [];
    for (const upload of pending) {
      if (this.expired(upload)) {
        await this.opts.store.remove(upload.clipId);
        this.settle(upload, {
          ok: false,
          error: { kind: 'dropped', message: 'Skipped: the server was unreachable for too long.' },
        });
      } else {
        live.push(upload);
      }
    }
    return live;
  }

  private expired(upload: PendingUpload): boolean {
    return this.opts.now() - (upload.queuedAt ?? upload.recordedAt) >= this.opts.maxRetryMs;
  }

  private schedule(pending: PendingUpload[]): void {
    clearTimeout(this.timer);
    if (pending.length === 0) return;
    const next = Math.min(...pending.map((u) => u.notBefore));
    this.timer = setTimeout(() => void this.drain(), Math.max(0, next - this.opts.now()));
  }

  private async attempt(upload: PendingUpload): Promise<void> {
    this.inFlight = upload.clipId;
    try {
      const result = await this.opts.analyze(upload);
      await this.opts.store.remove(upload.clipId);
      this.settle(upload, { ok: true, result });
    } catch (error) {
      await this.handleFailure(upload, error);
    } finally {
      this.inFlight = null;
    }
  }

  private async handleFailure(upload: PendingUpload, error: unknown): Promise<void> {
    const attempts = upload.attempts + 1;
    const delay =
      error instanceof ApiError ? backoffDelay(upload.attempts, error.retryAfterMs, this.opts) : 0;
    const retryAt = this.opts.now() + delay;
    const deadline = (upload.queuedAt ?? upload.recordedAt) + this.opts.maxRetryMs;
    if (error instanceof ApiError && error.retryable && retryAt < deadline) {
      await this.opts.store.put({ ...upload, attempts, notBefore: retryAt });
      return;
    }
    await this.opts.store.remove(upload.clipId);
    this.settle(upload, { ok: false, error: toFailure(error) });
  }

  private settle(upload: PendingUpload, outcome: UploadOutcome): void {
    void this.size().then((pending) => {
      this.opts.onSettled(upload, outcome, pending);
    });
  }
}

function byAge(a: PendingUpload, b: PendingUpload): number {
  return a.recordedAt - b.recordedAt;
}

function toFailure(error: unknown): UploadFailure {
  if (error instanceof ApiError) {
    return { kind: error.kind, message: error.message, status: error.status };
  }
  return { kind: 'client', message: error instanceof Error ? error.message : String(error) };
}
