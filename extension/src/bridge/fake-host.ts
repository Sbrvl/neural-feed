import type { NativePort } from './connection';
import {
  MAX_MESSAGE_BYTES,
  PROTOCOL_VERSION,
  byteLength,
  type WireActivity,
  type WireConfig,
  type WireRollup,
} from './messages';

type Message = Record<string, unknown> & { type?: unknown };

/** Characters per chunk when an answer is over MAX_MESSAGE_BYTES (the host uses 256 kB). */
const CHUNK_CHARS = 256 * 1024;

/**
 * An in-memory Mac app speaking native messaging protocol v1 like desktop/core/src/native.rs,
 * for tests: answers in order, pushes a newer config after an answer once asked, chunks answers
 * over 1 MB and refuses requests over it.
 */
export class FakeHost implements NativePort {
  events: Message[] = [];
  readonly acked = new Set<string>();
  readonly rollups = new Map<string, WireRollup>();
  readonly summaries = new Map<string, unknown>();
  /** Each day's sites and sessions, replaced whole. */
  readonly activity = new Map<string, WireActivity>();
  /** The optional requests this app takes; an older app lists none. */
  features: string[] = ['activity', 'reports'];
  config: { revision: number; config: WireConfig } | null = null;
  versions = { min: PROTOCOL_VERSION, max: PROTOCOL_VERSION };
  /** Whether the app's window is running, so a notification is shown now. */
  appRunning = true;
  /** The user deleted everything in the app; cleared by the extension's `wipe`. */
  wipeRequested = false;
  readonly notifications: Message[] = [];
  /** Random per store, like the app's; a new FakeHost is a reset app. */
  storeId = crypto.randomUUID();
  /** Every request received, in order. */
  readonly requests: Message[] = [];
  closed = false;
  private sentRevision: number | null = null;
  private readonly messageListeners: ((message: unknown) => void)[] = [];
  private readonly disconnectListeners: (() => void)[] = [];

  readonly onMessage = {
    addListener: (listener: (message: unknown) => void) => this.messageListeners.push(listener),
  };
  readonly onDisconnect = {
    addListener: (listener: () => void) => this.disconnectListeners.push(listener),
  };

  postMessage(message: unknown): void {
    if (this.closed) throw new Error('Attempting to use a disconnected port object');
    const request = message as Message;
    this.requests.push(request);
    const tooLarge = byteLength(message) > MAX_MESSAGE_BYTES;
    // Answers arrive later, as Chrome delivers them.
    queueMicrotask(() => {
      if (this.closed) return;
      this.send(
        tooLarge
          ? { type: 'error', code: 'too_large', message: 'over the limit' }
          : this.answer(request),
      );
      const push = this.pendingPush();
      if (push) this.send(push);
    });
  }

  /** The extension closed the port. */
  disconnect(): void {
    this.closed = true;
  }

  /** The app quit or crashed: the extension hears a disconnect. */
  crash(): void {
    this.closed = true;
    for (const listener of this.disconnectListeners) listener();
  }

  /** An edit made in the app: the next revision, pushed after the next answer. */
  setConfig(config: WireConfig): number {
    const revision = (this.config?.revision ?? 0) + 1;
    this.config = { revision, config };
    return revision;
  }

  rollup(day: string, scope: string): WireRollup | undefined {
    return this.rollups.get(`${day}/${scope}`);
  }

  private send(message: Message): void {
    const text = JSON.stringify({ v: PROTOCOL_VERSION, ...message });
    const pieces =
      byteLength(JSON.parse(text)) <= MAX_MESSAGE_BYTES
        ? null
        : Array.from({ length: Math.ceil(text.length / CHUNK_CHARS) }, (_, i) =>
            text.slice(i * CHUNK_CHARS, (i + 1) * CHUNK_CHARS),
          );
    const out = pieces
      ? pieces.map((data, index) => ({
          v: PROTOCOL_VERSION,
          type: 'chunk',
          index,
          count: pieces.length,
          data,
        }))
      : [JSON.parse(text) as unknown];
    for (const piece of out) for (const listener of this.messageListeners) listener(piece);
  }

  private pendingPush(): Message | null {
    if (this.sentRevision === null || this.config === null) return null;
    if (this.config.revision <= this.sentRevision) return null;
    this.sentRevision = this.config.revision;
    return {
      type: 'config',
      revision: this.config.revision,
      storeId: this.storeId,
      ...this.config.config,
    };
  }

  private answer(request: Message): Message {
    if (request.type !== 'hello' && request.v !== PROTOCOL_VERSION)
      return { type: 'error', code: 'unsupported_version', message: 'unsupported' };
    switch (request.type) {
      case 'hello':
        return {
          type: 'hello',
          appVersion: '0.0.0-test',
          minVersion: this.versions.min,
          maxVersion: this.versions.max,
          wipeRequested: this.wipeRequested,
          features: this.features,
        };
      case 'pull':
        return {
          type: 'events',
          events: this.events
            .filter((event) => !this.acked.has(String(event.id)))
            .slice(0, Number(request.max ?? 500)),
        };
      case 'ack': {
        const ids = request.ids as string[];
        const fresh = ids.filter(
          (id) => this.events.some((e) => e.id === id) && !this.acked.has(id),
        );
        const before = this.acked.size;
        for (const id of fresh) this.acked.add(id);
        return { type: 'acked', count: this.acked.size - before };
      }
      case 'rollups': {
        let stored = 0;
        let frozen = 0;
        for (const rollup of request.rollups as WireRollup[]) {
          const key = `${rollup.day}/${rollup.scope}`;
          if (this.rollups.get(key)?.closed === true) frozen++;
          else {
            this.rollups.set(key, rollup);
            stored++;
          }
        }
        return { type: 'stored', stored, frozen };
      }
      case 'summary':
        this.summaries.set(String(request.day), request.data);
        return { type: 'stored', stored: 1, frozen: 0 };
      case 'activity': {
        if (!this.features.includes('activity')) break;
        const days = request.days as WireActivity[];
        for (const day of days) this.activity.set(day.day, day);
        return { type: 'stored', stored: days.length, frozen: 0 };
      }
      case 'config': {
        const revision = this.config?.revision ?? 0;
        this.sentRevision = revision;
        const sameStore = request.storeId === undefined || request.storeId === this.storeId;
        return this.config && (request.sinceRevision !== revision || !sameStore)
          ? { type: 'config', revision, storeId: this.storeId, ...this.config.config }
          : { type: 'unchanged', revision, storeId: this.storeId };
      }
      case 'putConfig': {
        const { revision } = request;
        const config = {
          settings: request.settings,
          siteRules: request.siteRules,
          featureBlocks: request.featureBlocks,
        } as WireConfig;
        if (typeof revision !== 'number' || revision < 1)
          return { type: 'error', code: 'invalid', message: 'a config revision starts at 1' };
        if (revision > (this.config?.revision ?? 0)) this.config = { revision, config };
        const winner = this.config ?? { revision, config };
        this.sentRevision = winner.revision;
        return {
          type: 'config',
          revision: winner.revision,
          storeId: this.storeId,
          ...winner.config,
        };
      }
      case 'notify':
        this.notifications.push(request);
        return { type: 'notified', shown: this.appRunning };
      case 'wipe':
        this.rollups.clear();
        this.summaries.clear();
        this.activity.clear();
        this.config = null;
        this.sentRevision = null;
        this.storeId = crypto.randomUUID();
        this.wipeRequested = false;
        return { type: 'wiped' };
      default:
        break;
    }
    return { type: 'error', code: 'malformed', message: 'unknown request' };
  }
}
