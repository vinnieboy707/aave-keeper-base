// PURPOSE: Test file that checks ws watch.test for aave-keeper-base.
/**
 * The watch, on a fake socket and a fake clock.
 *
 * Four cases, one per law: a closed socket reconnects with growing backoff while
 * the poll keeps running; a head runs the pass and its hit carries `ws`; a poll
 * tick's hit carries `poll`; and the subscription is one JSON object, never a
 * batch. The close line is counted, because one line per attempt is the noise
 * this module exists to avoid.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LiveWatch, type Socket, type Transport, type WatchHit, type WatchTimers } from '../src/ws-watch.js';

interface Timer {
  id: number;
  at: number;
  run: () => void;
  every?: number;
}

class Clock implements WatchTimers {
  private time = 0;
  private nextId = 1;
  private timers: Timer[] = [];

  now(): number {
    return this.time;
  }

  setTimeout(run: () => void, ms: number): number {
    const id = this.nextId;
    this.nextId += 1;
    this.timers.push({ id, at: this.time + ms, run });
    return id;
  }

  setInterval(run: () => void, ms: number): number {
    const id = this.nextId;
    this.nextId += 1;
    this.timers.push({ id, at: this.time + ms, run, every: ms });
    return id;
  }

  clearTimeout(id: number): void {
    this.timers = this.timers.filter((timer) => timer.id !== id);
  }

  clearInterval(id: number): void {
    this.clearTimeout(id);
  }

  advance(ms: number): void {
    const target = this.time + ms;
    for (;;) {
      const due = this.timers.filter((timer) => timer.at <= target).sort((a, b) => a.at - b.at)[0];
      if (due === undefined) break;
      this.time = due.at;
      if (due.every === undefined) this.timers = this.timers.filter((timer) => timer.id !== due.id);
      else due.at += due.every;
      due.run();
    }
    this.time = target;
  }
}

class FakeSocket implements Socket {
  readonly sent: string[] = [];
  closed = false;
  private openHandler: (() => void) | undefined;
  private messageHandler: ((data: string) => void) | undefined;
  private closeHandler: (() => void) | undefined;
  private errorHandler: ((message: string) => void) | undefined;

  onOpen(handler: () => void): void {
    this.openHandler = handler;
  }

  onMessage(handler: (data: string) => void): void {
    this.messageHandler = handler;
  }

  onClose(handler: () => void): void {
    this.closeHandler = handler;
  }

  onError(handler: (message: string) => void): void {
    this.errorHandler = handler;
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.closed = true;
    this.closeHandler?.();
  }

  fireOpen(): void {
    this.openHandler?.();
  }

  fireMessage(data: string): void {
    this.messageHandler?.(data);
  }

  fireClose(): void {
    this.closeHandler?.();
  }

  fireError(message: string): void {
    this.errorHandler?.(message);
  }
}

const flush = (): Promise<void> => new Promise<void>((resolve) => setImmediate(resolve));

interface Harness {
  clock: Clock;
  sockets: FakeSocket[];
  passes: { transport: Transport; head?: string }[];
  hits: WatchHit[];
  logs: string[];
  watch: LiveWatch;
}

function harness(url: string | undefined): Harness {
  const clock = new Clock();
  const sockets: FakeSocket[] = [];
  const passes: { transport: Transport; head?: string }[] = [];
  const hits: WatchHit[] = [];
  const logs: string[] = [];
  const watch = new LiveWatch({
    url,
    connect: () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket;
    },
    pass: async (transport, head) => {
      passes.push({ transport, head });
      return { transport, head: head ?? '0x0', subject: 'operator', detail: {} };
    },
    timers: clock,
    log: (message) => logs.push(message),
    onHit: (hit) => hits.push(hit),
  });
  return { clock, sockets, passes, hits, logs, watch };
}

test('a closed socket reconnects with growing backoff, and the poll keeps running', async () => {
  const { clock, sockets, passes, logs, watch } = harness('wss://example.invalid');
  watch.start();
  assert.equal(sockets.length, 1);
  sockets[0]?.fireOpen();
  assert.equal(sockets[0]?.sent.length, 1);

  sockets[0]?.fireClose();
  assert.ok(logs.some((line) => /polling until the socket returns/.test(line)));

  clock.advance(999);
  assert.equal(sockets.length, 1, 'the first reconnect must wait, not spin');
  clock.advance(1);
  assert.equal(sockets.length, 2, 'the first reconnect waits 1 s');

  sockets[1]?.fireClose();
  clock.advance(1_999);
  assert.equal(sockets.length, 2, 'the second reconnect waits 2 s');
  clock.advance(1);
  assert.equal(sockets.length, 3);

  const before = passes.length;
  clock.advance(15_000);
  assert.ok(passes.length > before, 'the poller runs while the socket is down');
  assert.equal(passes[passes.length - 1]?.transport, 'poll');

  watch.stop();
});

test('the close line is said once per minute, not once per attempt', () => {
  const { clock, sockets, logs, watch } = harness('wss://example.invalid');
  watch.start();
  sockets[0]?.fireClose();
  sockets[0]?.fireClose();
  assert.equal(logs.filter((line) => /polling until/.test(line)).length, 1);

  clock.advance(59_000);
  sockets[0]?.fireClose();
  assert.equal(logs.filter((line) => /polling until/.test(line)).length, 1);

  clock.advance(2_000);
  sockets[0]?.fireClose();
  assert.equal(logs.filter((line) => /polling until/.test(line)).length, 2);
  watch.stop();
});

test('a head over the socket runs the pass, and the hit carries ws', async () => {
  const { sockets, passes, hits, watch } = harness('wss://example.invalid');
  watch.start();
  sockets[0]?.fireOpen();
  sockets[0]?.fireMessage(
    JSON.stringify({ jsonrpc: '2.0', method: 'eth_subscription', params: { result: { number: '0x10' } } }),
  );
  await flush();

  assert.deepEqual(passes[0], { transport: 'ws', head: '0x10' });
  assert.equal(hits[0]?.transport, 'ws');
  watch.stop();
});

test('a poll tick runs the same pass, and the hit carries poll', async () => {
  const { clock, passes, hits, watch } = harness(undefined);
  watch.start();
  clock.advance(15_000);
  await flush();

  assert.equal(passes[0]?.transport, 'poll');
  assert.equal(hits[0]?.transport, 'poll');
  watch.stop();
});

test('a non-websocket socket URL is refused and the poller carries the watch', async () => {
  const { clock, sockets, passes, logs, watch } = harness('https://example.invalid');
  watch.start();
  assert.equal(sockets.length, 0, 'no socket is built for an https URL');
  assert.ok(
    logs.some((line) => /is not a websocket scheme/.test(line)),
    'the refusal is logged with its cause',
  );
  clock.advance(15_000);
  await flush();
  assert.equal(passes[0]?.transport, 'poll');
  watch.stop();
});

test('a watch with no socket URL says so once and still polls', async () => {
  const { clock, sockets, logs, passes, watch } = harness(undefined);
  watch.start();
  assert.equal(sockets.length, 0);
  assert.match(logs[0] ?? '', /polling only/);
  clock.advance(15_000);
  await flush();
  assert.equal(passes[0]?.transport, 'poll');
  watch.stop();
});

test('the subscription is one JSON object, never a batch', () => {
  const { sockets, watch } = harness('wss://example.invalid');
  watch.start();
  sockets[0]?.fireOpen();

  assert.equal(sockets[0]?.sent.length, 1);
  const body: unknown = JSON.parse(sockets[0]?.sent[0] ?? 'null');
  assert.equal(Array.isArray(body), false, 'a JSON array is a batch');
  const message = body as { method?: unknown; params?: unknown };
  assert.equal(message.method, 'eth_subscribe');
  assert.deepEqual(message.params, ['newHeads']);
  watch.stop();
});
