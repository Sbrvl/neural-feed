import { describe, expect, it, vi } from 'vitest';
import { generateSyntheticData } from '@neuralfeed/core/fixtures/synthetic';
import { computeMetrics } from '@neuralfeed/core/metrics/registry';
import { buildDailyRollups } from '@neuralfeed/core/rollup/build';
import type { DayKey } from '@neuralfeed/core/time';
import { Connection, Disconnected, HostError, type NativePort } from './connection';
import { FakeHost } from './fake-host';
import {
  byteLength,
  HostMessageSchema,
  MAX_MESSAGE_BYTES,
  rollupMessages,
  type ConfigMessage,
} from './messages';

function connect(port: NativePort = new FakeHost(), timeoutMs?: number) {
  const configs: ConfigMessage[] = [];
  const onClose = vi.fn();
  const connection = new Connection(
    port,
    { onConfig: (message) => configs.push(message), onClose },
    timeoutMs,
  );
  return { connection, configs, onClose };
}

/** A port whose host says only what the test makes it say. */
function scriptedPort() {
  const listeners: ((message: unknown) => void)[] = [];
  const port: NativePort & { say(message: unknown): void; sent: unknown[] } = {
    sent: [],
    postMessage(message) {
      this.sent.push(message);
    },
    disconnect: vi.fn(),
    onMessage: { addListener: (listener) => listeners.push(listener) },
    onDisconnect: { addListener: vi.fn() },
    say(message) {
      for (const listener of listeners) listener(message);
    },
  };
  return port;
}

/** Requests go out after those queued before them: waits until this one is on the wire. */
const sent = (port: { sent: unknown[] }) =>
  vi.waitFor(() => {
    expect(port.sent).toHaveLength(1);
  });

const bigConfig = (rules: number) => ({
  settings: {},
  siteRules: Array.from({ length: rules }, (_, i) => ({ id: `rule-${i}`, note: 'é'.repeat(100) })),
  featureBlocks: {},
});

describe('Connection', () => {
  it('joins a chunked answer and hands config messages to onConfig', async () => {
    const host = new FakeHost();
    // Valid configs stay well under 1 MB; settings the extension ignores can make one bigger.
    host.setConfig({ settings: { note: 'é'.repeat(600_000) }, siteRules: [], featureBlocks: {} });
    const { connection, configs } = connect(host);
    const answer = await connection.request({ type: 'config' });
    expect(answer.type).toBe('config');
    expect(configs).toHaveLength(1);
    expect(host.requests).toHaveLength(1);
    expect(configs[0]?.type === 'config' && configs[0].settings.note).toHaveLength(600_000);
  });

  it('drops chunks that come out of order and stays usable', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const port = scriptedPort();
    const { connection } = connect(port);
    const pending = connection.request({ type: 'pull', max: 10 });
    await sent(port);
    const text = JSON.stringify({ v: 1, type: 'events', events: [] });
    port.say({ v: 1, type: 'chunk', index: 1, count: 2, data: text.slice(5) });
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/out of order/));
    port.say({ v: 1, type: 'chunk', index: 0, count: 2, data: text.slice(0, 5) });
    port.say({ v: 1, type: 'chunk', index: 1, count: 2, data: text.slice(5) });
    await expect(pending).resolves.toMatchObject({ type: 'events', events: [] });
  });

  it('refuses a request over 1 MB with too_large, and the next request still works', async () => {
    const { connection } = connect();
    const huge = { type: 'putConfig', revision: 1, ...bigConfig(10_000) } as const;
    expect(byteLength(huge)).toBeGreaterThan(MAX_MESSAGE_BYTES);
    await expect(connection.request(huge)).rejects.toEqual(
      new HostError('too_large', 'over the limit'),
    );
    await expect(connection.request({ type: 'pull', max: 1 })).resolves.toMatchObject({
      type: 'events',
    });
  });

  it('treats a config between answers as a push', async () => {
    const port = scriptedPort();
    const { connection, configs } = connect(port);
    const pending = connection.request({ type: 'ack', ids: ['a'] });
    await sent(port);
    port.say({ v: 1, type: 'unchanged', revision: 4, storeId: 's1' });
    port.say({ v: 1, type: 'acked', count: 1 });
    await expect(pending).resolves.toEqual({ type: 'acked', count: 1 });
    expect(configs).toEqual([{ type: 'unchanged', revision: 4, storeId: 's1' }]);
  });

  it('ignores malformed messages from the host', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const port = scriptedPort();
    const { connection } = connect(port);
    const pending = connection.request({ type: 'ack', ids: [] });
    await sent(port);
    port.say({ v: 1, type: 'acked', count: -1 });
    port.say({ v: 1, type: 'acked', count: 0 });
    await expect(pending).resolves.toEqual({ type: 'acked', count: 0 });
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('fails pending requests when the port closes, and every later one', async () => {
    const host = new FakeHost();
    host.postMessage = () => undefined;
    const { connection, onClose } = connect(host);
    const pending = connection.request({ type: 'pull', max: 1 });
    host.crash();
    await expect(pending).rejects.toBeInstanceOf(Disconnected);
    await expect(connection.request({ type: 'pull', max: 1 })).rejects.toBeInstanceOf(Disconnected);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(connection.open).toBe(false);
  });

  it('closes the port when the host stops answering', async () => {
    const port = scriptedPort();
    const { connection, onClose } = connect(port, 10);
    await expect(connection.request({ type: 'pull', max: 1 })).rejects.toBeInstanceOf(Disconnected);
    expect(port.disconnect).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('config caps', () => {
  it('refuses more than 500 rules and drops unknown switches', () => {
    const parse = (siteRules: unknown[], featureBlocks: Record<string, boolean>) =>
      HostMessageSchema.safeParse({
        type: 'config',
        revision: 1,
        storeId: 's1',
        settings: {},
        siteRules,
        featureBlocks,
      });
    expect(
      parse(
        Array.from({ length: 501 }, () => ({})),
        {},
      ).success,
    ).toBe(false);
    const ok = parse([], { 'hide.youtube': true, 'feature.myspace.top8': true });
    expect(ok.success && ok.data.type === 'config' && ok.data.featureBlocks).toEqual({
      'hide.youtube': true,
    });
  });
});

describe('rollupMessages', () => {
  const day = '2026-12-19' as DayKey;
  const data = generateSyntheticData({ start: '2026-12-13', days: 7, timeZone: 'UTC' });
  const records = { ...data, items: new Map(data.items.map((item) => [item.key, item])) };
  const settings = { timeZone: 'UTC', bedtimeMinute: 23 * 60 };

  it('marks past days closed and packs many rollups under 1 MB a message', () => {
    const one = buildDailyRollups(day, records, settings);
    const many = Array.from({ length: 400 }, (_, i) =>
      one.map((rollup) => ({
        ...rollup,
        day: `2025-${String(1 + (i % 12)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}` as DayKey,
      })),
    ).flat();
    const { messages, skipped } = rollupMessages([...many, ...one], day);
    expect(skipped).toBe(0);
    expect(messages.length).toBeGreaterThan(1);
    for (const message of messages)
      expect(byteLength({ v: 1, ...message })).toBeLessThan(MAX_MESSAGE_BYTES);
    const wire = messages.flatMap((message) => message.rollups);
    expect(wire).toHaveLength(many.length + one.length);
    expect(wire.filter((rollup) => !rollup.closed).every((rollup) => rollup.day === day)).toBe(
      true,
    );
  });

  it('prepares a day for sending within the 50 ms budget (spec section 18)', () => {
    const rollups = buildDailyRollups(day, records, settings);
    const started = performance.now();
    rollupMessages(rollups, day);
    computeMetrics({ rollups });
    expect(performance.now() - started).toBeLessThan(50);
  });
});
