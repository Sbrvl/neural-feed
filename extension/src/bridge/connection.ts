import {
  ANSWERS,
  HostMessageSchema,
  PROTOCOL_VERSION,
  type Answer,
  type ConfigMessage,
  type HostMessage,
  type Request,
} from './messages';

/** The part of a native messaging port the bridge uses; tests pass a fake host. */
export interface NativePort {
  postMessage(message: unknown): void;
  disconnect(): void;
  onMessage: { addListener(listener: (message: unknown) => void): void };
  onDisconnect: { addListener(listener: () => void): void };
}

/** The host answered a request with `error {code, message}`; the connection stays open. */
export class HostError extends Error {
  override name = 'HostError';
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** The port closed, or the host stopped answering, before a request was answered. */
export class Disconnected extends Error {
  override name = 'Disconnected';
}

/** A request the host hasn't answered in this long counts as a broken connection. */
export const REQUEST_TIMEOUT_MS = 15_000;

interface Waiting {
  expects: readonly HostMessage['type'][];
  settle(result: HostMessage | Error): void;
}

/**
 * One open port to the host. Requests go one at a time: the host answers in order and may push
 * a newer config after any answer, so with one request in flight every other message is a push.
 * Chunked messages are joined before they are read. Every config or unchanged message, answer or
 * push, also goes to `onConfig`.
 */
export class Connection {
  private queue: Promise<unknown> = Promise.resolve();
  private waiting: Waiting | null = null;
  private chunks: string[] = [];
  private closed = false;

  constructor(
    private readonly port: NativePort,
    private readonly handlers: { onConfig(message: ConfigMessage): void; onClose(): void },
    private readonly timeoutMs = REQUEST_TIMEOUT_MS,
  ) {
    port.onMessage.addListener((message) => {
      this.receive(message);
    });
    port.onDisconnect.addListener(() => {
      this.close();
    });
  }

  get open(): boolean {
    return !this.closed;
  }

  request<T extends Request['type']>(message: Extract<Request, { type: T }>): Promise<Answer<T>> {
    const run = this.queue.then(() => this.send<T>(message));
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** Closes the port from this side; Chrome reports no disconnect to the side that closes. */
  disconnect(): void {
    if (this.closed) return;
    this.port.disconnect();
    this.close();
  }

  private send<T extends Request['type']>(message: Extract<Request, { type: T }>) {
    return new Promise<Answer<T>>((resolve, reject) => {
      if (this.closed) {
        reject(new Disconnected('The connection to the Mac app is closed.'));
        return;
      }
      const timer = setTimeout(() => {
        this.waiting?.settle(new Disconnected('The Mac app did not answer in time.'));
        this.disconnect();
      }, this.timeoutMs);
      const expects: readonly HostMessage['type'][] = ANSWERS[message.type];
      this.waiting = {
        expects,
        settle: (result) => {
          clearTimeout(timer);
          this.waiting = null;
          // The answer's type is one of `expects`, checked in receive().
          if (result instanceof Error) reject(result);
          else resolve(result as Answer<T>);
        },
      };
      try {
        this.port.postMessage({ v: PROTOCOL_VERSION, ...message });
      } catch (error) {
        this.waiting.settle(
          new Disconnected('The Mac app could not be reached.', { cause: error }),
        );
      }
    });
  }

  private receive(raw: unknown): void {
    if (this.closed) return;
    const parsed = HostMessageSchema.safeParse(raw);
    if (!parsed.success) {
      console.warn('NeuralFeed ignored a malformed message from the Mac app', parsed.error.issues);
      return;
    }
    const message = parsed.data;
    if (message.type === 'chunk') {
      this.join(message);
      return;
    }
    const isConfig = message.type === 'config' || message.type === 'unchanged';
    if (isConfig) this.handlers.onConfig(message);
    const waiting = this.waiting;
    if (message.type === 'error') {
      if (waiting) waiting.settle(new HostError(message.code, message.message));
      else console.warn(`The Mac app reported ${message.code}: ${message.message}`);
    } else if (waiting?.expects.includes(message.type)) waiting.settle(message);
    else if (!isConfig)
      console.warn(`NeuralFeed ignored an unexpected ${message.type} message from the Mac app`);
  }

  private join(chunk: Extract<HostMessage, { type: 'chunk' }>): void {
    if (chunk.index !== this.chunks.length || chunk.index >= chunk.count) {
      this.chunks = [];
      console.warn('NeuralFeed dropped a chunked message from the Mac app that came out of order');
      return;
    }
    this.chunks.push(chunk.data);
    if (this.chunks.length < chunk.count) return;
    const text = this.chunks.join('');
    this.chunks = [];
    let whole: unknown;
    try {
      whole = JSON.parse(text);
    } catch (error) {
      console.warn('NeuralFeed could not read a chunked message from the Mac app', error);
      return;
    }
    this.receive(whole);
  }

  private close(): void {
    if (this.closed) return;
    this.closed = true;
    this.chunks = [];
    this.waiting?.settle(new Disconnected('The Mac app closed the connection.'));
    this.handlers.onClose();
  }
}
