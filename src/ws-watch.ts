// PURPOSE: The live watch: new heads over a socket, and a poller underneath that never.
/**
 * The live watch: new heads over a socket, and a poller underneath that never
 * stops.
 *
 * Three laws, and each one is a test:
 *
 * 1. **A dead socket degrades, it does not stop the watch.** The HTTPS poll runs
 *    on its own timer from the first second to the last, whether or not a socket
 *    exists. The socket only makes a pass happen sooner.
 * 2. **A reconnect waits, and the wait grows.** 1 s, 2 s, 4 s, up to a minute.
 *    A closed socket is said once per minute, not once per attempt: a failed
 *    reconnect every second must not become sixty log lines a minute.
 * 3. **Every hit carries its transport.** `ws` or `poll` is recorded with the
 *    hit, so the socket's worth is a measurement, not an opinion.
 *
 * The pass itself is injected. This module owns the transport and nothing else:
 * it has no key, no signer and no send.
 */

import { socketUrlRefusal } from './triggers.js';

export type Transport = 'ws' | 'poll';

/** What a pass found. The transport is the point of the record. */
export interface WatchHit {
  transport: Transport;
  /** The head the pass ran for, hex, when one is known. */
  head: string;
  subject: string;
  detail: Record<string, unknown>;
}

/** The small part of a WebSocket this module needs. */
export interface Socket {
  onOpen(handler: () => void): void;
  onMessage(handler: (data: string) => void): void;
  onClose(handler: () => void): void;
  onError(handler: (message: string) => void): void;
  send(data: string): void;
  close(): void;
}

export interface WatchTimers {
  /** The id is opaque to this module: a fake clock uses numbers, Node uses handles. */
  setTimeout(handler: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
  setInterval(handler: () => void, ms: number): unknown;
  clearInterval(id: unknown): void;
  now(): number;
}

export interface WatchOptions {
  /** `undefined` means polling only. A key in the URL is never printed. */
  url: string | undefined;
  connect: (url: string) => Socket;
  /** One pass, used by both transports. The transport is passed, not guessed. */
  pass: (transport: Transport, head?: string) => Promise<WatchHit | undefined>;
  pollMs?: number;
  backoffMs?: number;
  maxBackoffMs?: number;
  closeReportMs?: number;
  timers?: WatchTimers;
  log?: (message: string) => void;
  onHit?: (hit: WatchHit) => void;
}

/** The real timers. Ids are numeric handles, so the interface stays opaque. */
function systemTimers(): WatchTimers {
  const handles = new Map<number, ReturnType<typeof setTimeout>>();
  let next = 1;
  return {
    setTimeout: (handler, ms) => {
      const id = next;
      next += 1;
      handles.set(
        id,
        setTimeout(() => {
          handles.delete(id);
          handler();
        }, ms),
      );
      return id;
    },
    clearTimeout: (id) => {
      if (typeof id !== 'number') return;
      const handle = handles.get(id);
      if (handle === undefined) return;
      clearTimeout(handle);
      handles.delete(id);
    },
    setInterval: (handler, ms) => {
      const id = next;
      next += 1;
      handles.set(id, setInterval(handler, ms));
      return id;
    },
    clearInterval: (id) => {
      if (typeof id !== 'number') return;
      const handle = handles.get(id);
      if (handle === undefined) return;
      clearInterval(handle);
      handles.delete(id);
    },
    now: () => Date.now(),
  };
}

const SUBSCRIBE = JSON.stringify({
  jsonrpc: '2.0',
  id: 1,
  method: 'eth_subscribe',
  params: ['newHeads'],
});

export class LiveWatch {
  private readonly url: string | undefined;
  private readonly socketRefusal: string | undefined;
  private readonly connect: (url: string) => Socket;
  private readonly pass: (transport: Transport, head?: string) => Promise<WatchHit | undefined>;
  private readonly pollMs: number;
  private readonly backoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly closeReportMs: number;
  private readonly timers: WatchTimers;
  private readonly log: (message: string) => void;
  private readonly onHit: ((hit: WatchHit) => void) | undefined;

  private socket: Socket | undefined;
  private pollTimer: unknown = undefined;
  private reconnectTimer: unknown = undefined;
  private stopped = true;
  private running = false;
  private attempts = 0;
  private lastCloseReport = Number.NEGATIVE_INFINITY;
  private readonly hitList: WatchHit[] = [];
  private readonly counts: Record<Transport, number> = { ws: 0, poll: 0 };

  constructor(options: WatchOptions) {
    this.url = options.url;
    this.socketRefusal = socketUrlRefusal(options.url);
    this.connect = options.connect;
    this.pass = options.pass;
    this.pollMs = options.pollMs ?? 15_000;
    this.backoffMs = options.backoffMs ?? 1_000;
    this.maxBackoffMs = options.maxBackoffMs ?? 60_000;
    this.closeReportMs = options.closeReportMs ?? 60_000;
    this.timers = options.timers ?? systemTimers();
    this.log = options.log ?? ((message) => console.log(message));
    this.onHit = options.onHit;
  }

  get hits(): readonly WatchHit[] {
    return this.hitList;
  }

  get transports(): { ws: number; poll: number } {
    return { ws: this.counts.ws, poll: this.counts.poll };
  }

  get connected(): boolean {
    return this.socket !== undefined;
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.pollTimer = this.timers.setInterval(() => this.tick('poll'), this.pollMs);
    if (this.url === undefined) {
      this.log('watch: no socket URL; polling only');
      return;
    }
    if (this.socketRefusal !== undefined) {
      this.log(`watch: ${this.socketRefusal}`);
      return;
    }
    this.open();
  }

  stop(): void {
    this.stopped = true;
    if (this.pollTimer !== undefined) this.timers.clearInterval(this.pollTimer);
    this.pollTimer = undefined;
    if (this.reconnectTimer !== undefined) this.timers.clearTimeout(this.reconnectTimer);
    this.reconnectTimer = undefined;
    const socket = this.socket;
    this.socket = undefined;
    socket?.close();
    this.log(
      `watch: stopped (ws ${this.counts.ws}, poll ${this.counts.poll}, ${this.hitList.length} hit(s))`,
    );
  }

  private open(): void {
    if (this.stopped || this.url === undefined || this.socketRefusal !== undefined) return;
    let socket: Socket;
    try {
      socket = this.connect(this.url);
    } catch (err) {
      this.lost(`the socket could not open: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
      return;
    }
    this.socket = socket;
    socket.onOpen(() => {
      this.attempts = 0;
      socket.send(SUBSCRIBE);
      this.log('watch: socket open, subscribed to newHeads');
    });
    socket.onMessage((data) => this.onMessage(data));
    socket.onClose(() => this.lost('the socket closed'));
    socket.onError((message) => this.lost(message));
  }

  private onMessage(data: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(data);
      // strict: a frame that is not JSON is not a head; the socket stays alive
    } catch {
      return;
    }
    if (typeof parsed !== 'object' || parsed === null) return;
    const message = parsed as { method?: unknown; params?: { result?: { number?: unknown } } };
    if (message.method !== 'eth_subscription') return;
    const head = message.params?.result?.number;
    this.tick('ws', typeof head === 'string' ? head : undefined);
  }

  private lost(reason: string): void {
    if (this.stopped) return;
    // One report per window, however many attempts happen inside it.
    const now = this.timers.now();
    if (now - this.lastCloseReport >= this.closeReportMs) {
      this.lastCloseReport = now;
      this.log(`watch: ${reason}; polling until the socket returns`);
    }
    const socket = this.socket;
    this.socket = undefined;
    if (socket !== undefined) socket.close();
    // A second close while a reconnect is already waiting must not add another.
    if (this.reconnectTimer !== undefined) return;
    this.attempts += 1;
    const delay = Math.min(this.maxBackoffMs, this.backoffMs * 2 ** (this.attempts - 1));
    this.reconnectTimer = this.timers.setTimeout(() => {
      this.reconnectTimer = undefined;
      this.open();
    }, delay);
  }

  private tick(transport: Transport, head?: string): void {
    if (this.stopped || this.running) return;
    this.running = true;
    void this.pass(transport, head)
      .then((hit) => {
        if (hit === undefined) return;
        this.hitList.push(hit);
        this.counts[transport] += 1;
        this.onHit?.(hit);
      })
      .catch((err: unknown) => {
        this.log(
          `watch: the ${transport} pass failed: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`,
        );
      })
      .finally(() => {
        this.running = false;
      });
  }
}

