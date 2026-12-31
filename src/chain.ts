// PURPOSE: Chain — keeper module. Its exported behavior is guarded by tests and by callers in src/.
/**
 * chain — keeper module. Its exported behavior is guarded by tests and by callers in src/.
 */
import {
  createPublicClient,
  createTransport,
  createWalletClient,
  http,
  webSocket,
  type Chain,
  type EIP1193RequestFn,
  type Transport,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { getWebSocketRpcClient, socketClientCache } from 'viem/utils';
import { BASE_CHAIN_ID, ETHEREUM_CHAIN_ID, chainEntry } from './chains.js';
import {
  detectActionLoop,
  pruneLoopHistory,
  type DeathLoopCode,
  type DeathLoopPolicy,
  type LoopEvent,
} from './death-loop.js';
import type { Config } from './config.js';
import { log, redactSecrets } from './logger.js';
import { mainnetWriteTransport } from './write-path.js';
import {
  RateBudgetController,
  loadRateBudgetConfig,
  type RateBudgetConfig,
  type RateBudgetLease,
  type RateHost,
} from './rate-budget.js';

/**
 * True when an error is Node's `Sent before connected.` WebSocket send race
 * (also reported as ERR_SOCKET_NOT_CONNECTED), including inside a cause chain.
 * Kept in this Tier 0 module so the transport does not depend on the fatal
 * handler; fatal.ts re-exports it for its own callers.
 */
export function socketSendBeforeOpen(err: unknown): boolean {
  let current: unknown = err;
  for (let depth = 0; depth < 6 && current !== undefined && current !== null; depth += 1) {
    const message = current instanceof Error ? current.message : typeof current === 'string' ? current : '';
    const cause = current instanceof Error ? (current as Error & { cause?: unknown }).cause : undefined;
    const code = typeof current === 'object' && current !== null ? (current as { code?: unknown }).code : undefined;
    if (/sent before connected/i.test(message) || code === 'ERR_SOCKET_NOT_CONNECTED') return true;
    current = cause;
  }
  return false;
}

/** One cached viem socket client: the URL it belongs to and the close that ends it. */
interface CachedSocketClient {
  readonly url: string;
  close(): void;
}

type WebSocketTransportFactory = ReturnType<typeof webSocket>;

/**
 * The websocket transport with the startup race closed.
 *
 * `Sent before connected.` is a synchronous send on a socket that is still
 * CONNECTING. Viem's fallback would normally try the next HTTP endpoint, but the
 * error can escape before it does, and the fatal handler then treats it as a
 * crash. Converting that one error into a normal transport failure makes the
 * budget router move to the next host.
 *
 * retryCount is 0: a failed websocket request is cooled down and the next host
 * takes it at once instead of retrying the bad host inside viem.
 */
function guardedWebSocket(url: string): WebSocketTransportFactory {
  const inner = webSocket(url, { retryCount: 0 });
  return ((params: Parameters<WebSocketTransportFactory>[0]) => {
    const transport = inner({ ...params, retryCount: 0 });
    return {
      ...transport,
      async request(...args: Parameters<typeof transport.request>) {
        try {
          return await transport.request(...args);
        } catch (err) {
          if (socketSendBeforeOpen(err)) {
            throw new Error('websocket RPC send before connected; falling back to HTTP');
          }
          throw err;
        }
      },
    };
  }) as WebSocketTransportFactory;
}

/**
 * Waits for the websocket RPC socket to open before the first read.
 *
 * Called before `client.getChainId()` so a slow or refused socket cannot be hit
 * by an immediate read. A failure is reported, never thrown: the HTTP fallback
 * behind the websocket carries startup when the socket does not open.
 */
export interface WarmRpcResult {
  ready: boolean;
  error?: string;
}

export async function prewarmRpcSocket(
  url: string | undefined,
  options: { timeoutMs?: number; open?: (target: string) => Promise<unknown> } = {},
): Promise<WarmRpcResult> {
  if (url === undefined) return { ready: false, error: 'no websocket URL configured' };
  const open = options.open ?? ((target: string) => getWebSocketRpcClient(target));
  const timeoutMs = options.timeoutMs ?? 5_000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      open(url),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`the websocket did not open within ${timeoutMs} ms`));
        }, timeoutMs);
        timer.unref?.();
      }),
    ]);
    return { ready: true };
  } catch (err) {
    return {
      ready: false,
      error: err instanceof Error ? err.message.split('\n')[0] ?? err.name : String(err),
    };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** The host name of an RPC URL, safe to log. The full URL is never printed. */
export function rpcHostLabel(url: string): string {
  if (!URL.canParse(url)) return 'an unparseable RPC URL';
  return new URL(url).host;
}

/**
 * One host's proactive budget: a token bucket with a steady refill rate, a
 * bucket capacity (`burst`) and a reserved safety `margin`.
 *
 * A request reserves one token only when at least `1 + margin` tokens are in
 * the bucket, so the bucket never drains below the margin and the usable burst
 * is `burst - margin`. The steady rate and the bucket sit below the host's
 * documented free limit; where no numeric limit is published, the conservative
 * default below is used and named in the audit doc.
 */
export interface HostBudget {
  /** Steady refill rate, requests per second. */
  steadyPerSec: number;
  /** Token bucket capacity (burst). */
  burst: number;
  /** Tokens kept as a safety margin; never spent. */
  margin: number;
  /** The documented limit this budget stays under, or the conservative default. */
  documented: string;
  /** The source of the documented limit, URL or measurement note. */
  source: string;
  /** The date the limit or default was read, California time. */
  readAt: string;
}

/** Conservative budget for any host whose numeric free limit is not published. */
export const DEFAULT_HOST_BUDGET: HostBudget = {
  steadyPerSec: 0.5,
  burst: 2,
  margin: 1,
  documented: 'no numeric limit published; conservative default',
  source: 'conservative default (no host limit known)',
  readAt: '2026-12-20',
};

/**
 * One table for every host the keeper can reach by default. The audit doc
 * `docs/audit/m240-proactive-rpc-failover-2026-12-20.md` carries the same rows,
 * the documented limit text and the read date. The chosen budget is well under
 * the documented limit; a host not listed here uses DEFAULT_HOST_BUDGET.
 */
export const HOST_RATE_LIMITS: Readonly<Record<string, HostBudget>> = {
  'eth.drpc.org': {
    steadyPerSec: 2,
    burst: 3,
    margin: 1,
    documented: 'Free plan 25 requests per second',
    source: 'https://drpc.org/docs/pricing/plans',
    readAt: '2026-12-20',
  },
  'base.drpc.org': {
    steadyPerSec: 2,
    burst: 3,
    margin: 1,
    documented: 'Free plan 25 requests per second',
    source: 'https://drpc.org/docs/pricing/plans',
    readAt: '2026-12-20',
  },
  'mainnet.gateway.tenderly.co': {
    steadyPerSec: 1,
    burst: 2,
    margin: 1,
    documented: 'keyless public endpoint 20 TUs per second, 5 eth_call per second',
    source: 'https://docs.tenderly.co/node-rpc/overview',
    readAt: '2026-12-20',
  },
  'gateway.tenderly.co': {
    steadyPerSec: 1,
    burst: 2,
    margin: 1,
    documented: 'keyless public endpoint 20 TUs per second, 5 eth_call per second',
    source: 'https://docs.tenderly.co/node-rpc/overview',
    readAt: '2026-12-20',
  },
  'rpc.flashbots.net': {
    steadyPerSec: 0.2,
    burst: 2,
    margin: 1,
    documented: 'eth_call 200 per IP per 5 minutes (0.667 per second), other methods 600 per IP per 5 minutes',
    source: 'https://docs.flashbots.net/flashbots-protect/ratelimiting',
    readAt: '2026-12-20',
  },
  'ethereum-rpc.publicnode.com': {
    steadyPerSec: 0.5,
    burst: 2,
    margin: 1,
    documented: 'no numeric limit published; shared endpoint is rate-limited and may return HTTP 429',
    source: 'https://publicnode.com/llms.txt',
    readAt: '2026-12-20',
  },
  'base-rpc.publicnode.com': {
    steadyPerSec: 0.5,
    burst: 2,
    margin: 1,
    documented: 'no numeric limit published; shared endpoint is rate-limited and may return HTTP 429',
    source: 'https://publicnode.com/llms.txt',
    readAt: '2026-12-20',
  },
  'eth.blocktailor.com': {
    steadyPerSec: 0.25,
    burst: 2,
    margin: 1,
    documented: 'free tier nominal limit 60 requests per minute per account (1 per second)',
    source: 'https://www.blocktailor.com/terms',
    readAt: '2026-12-20',
  },
  'rpc-base.blockmachine.io': {
    steadyPerSec: 0.25,
    burst: 2,
    margin: 1,
    documented: 'keyless free tier 60 RU per minute per IP (1 per second)',
    source: 'https://blockmachine.io/base-rpc',
    readAt: '2026-12-20',
  },
  'base-mainnet.gateway.tatum.io': {
    steadyPerSec: 0.02,
    burst: 2,
    margin: 1,
    documented: 'no API key RPC Gateway 5 requests per minute per IP (0.0833 per second)',
    source: 'https://docs.tatum.io/docs/error-429',
    readAt: '2026-12-20',
  },
  'base-rpc.blockreq.com': {
    steadyPerSec: 1,
    burst: 2,
    margin: 1,
    documented: 'free plan 10 sustained requests per second and 30 burst',
    source: 'https://blockreq.com/docs/pricing/plans',
    readAt: '2026-12-20',
  },
  'base.daybreak-rpc.network': {
    steadyPerSec: 0.25,
    burst: 2,
    margin: 1,
    documented: 'no numeric free limit published; free MEV-rebate RPC, conservative budget',
    source: 'https://daybreak-rpc.network/',
    readAt: '2026-12-23',
  },
  'arb1.arbitrum.io': {
    steadyPerSec: 0.5,
    burst: 2,
    margin: 1,
    documented: 'official public RPC: no published rate limit, no uptime or latency guarantee; conservative budget',
    source: 'https://docs.arbitrum.io/arbitrum-essentials/reference/node-providers',
    readAt: '2026-12-23',
  },
  'arbitrum-one-rpc.publicnode.com': {
    steadyPerSec: 0.5,
    burst: 2,
    margin: 1,
    documented: 'no numeric limit published; shared endpoint is rate-limited and may return HTTP 429',
    source: 'https://publicnode.com/llms.txt',
    readAt: '2026-12-23',
  },
  'arbitrum-rpc.publicnode.com': {
    steadyPerSec: 0.5,
    burst: 2,
    margin: 1,
    documented: 'no numeric limit published; shared endpoint is rate-limited and may return HTTP 429',
    source: 'https://publicnode.com/llms.txt',
    readAt: '2026-12-23',
  },
};

/** The budget for one URL, with an optional test override keyed by host name. */
export function hostBudgetFor(
  url: string,
  overrides?: Readonly<Record<string, Partial<HostBudget>>>,
): HostBudget {
  const host = rpcHostLabel(url);
  const base = HOST_RATE_LIMITS[host] ?? DEFAULT_HOST_BUDGET;
  const override = overrides?.[host];
  if (override === undefined) return base;
  return { ...base, ...override };
}

export interface RpcTransportArgs {
  method: string;
  params?: unknown;
}

export interface RpcHostTransport {
  request(args: RpcTransportArgs, options?: { signal?: AbortSignal }): Promise<unknown>;
}

export interface RpcHost {
  readonly url: string;
  readonly kind: 'http' | 'ws';
  readonly transport: RpcHostTransport;
}

export type RpcBudgetLog = (level: 'warn' | 'error', line: string) => void;

export interface RpcBudgetOptions {
  hosts: readonly RpcHost[];
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  log?: RpcBudgetLog;
  budgets?: Readonly<Record<string, Partial<HostBudget>>>;
  baseCooldownMs?: number;
  maxCooldownMs?: number;
  /** Death-loop limits for repeated fallback transitions; defaults in death-loop.ts. */
  deathLoop?: Partial<DeathLoopPolicy>;
}

/** Raised when no host can take a request. The message says FAILED, never zero. */
export class RpcBudgetError extends Error {
  readonly method: string;
  readonly hosts: readonly string[];

  constructor(method: string, message: string, hosts: readonly string[]) {
    super(message);
    this.name = 'RpcBudgetError';
    this.method = method;
    this.hosts = hosts;
  }
}

/** Raised when RPC fallback itself is looping; the router stops instead of retrying. */
export class RpcDeathLoopError extends RpcBudgetError {
  readonly code: DeathLoopCode;

  constructor(method: string, message: string, hosts: readonly string[], code: DeathLoopCode) {
    super(method, message, hosts);
    this.name = 'RpcDeathLoopError';
    this.code = code;
  }
}

interface HostState {
  readonly key: string;
  readonly name: string;
  readonly budget: HostBudget;
  failures: number;
  cooldownUntil: number;
}

interface HostFailure {
  kind: 'rate-limit' | 'server' | 'timeout' | 'method-unavailable' | 'socket' | 'http' | 'error';
  status?: number;
  message: string;
}

/** Every error in a cause chain, for status and revert classification. */
function errorChain(err: unknown): unknown[] {
  const out: unknown[] = [];
  let current: unknown = err;
  for (let depth = 0; depth < 8 && current !== undefined && current !== null; depth += 1) {
    out.push(current);
    current = current instanceof Error ? (current as Error & { cause?: unknown }).cause : undefined;
  }
  return out;
}

/** A revert is an answer from the chain, not a host failure. It is never cooled. */
function isRevertError(err: unknown): boolean {
  for (const item of errorChain(err)) {
    if (!(item instanceof Error)) continue;
    const code = (item as Error & { code?: unknown }).code;
    if (code === 3) return true;
    if (/execution reverted|revert/i.test(`${item.name} ${item.message}`)) return true;
  }
  return false;
}

function statusOfError(err: unknown, raw: string): number | undefined {
  for (const item of errorChain(err)) {
    if (!(item instanceof Error)) continue;
    const status = (item as Error & { status?: unknown }).status;
    if (typeof status === 'number' && Number.isInteger(status)) return status;
  }
  const match = /\b(?:Status|HTTP|status)\s*:?\s*(\d{3})\b/.exec(raw);
  return match?.[1] === undefined ? undefined : Number(match[1]);
}

/** One short, host-only line for a host failure, with the URL and key scrubbed. */
function classifyHostFailure(err: unknown, host: RpcHost): HostFailure {
  const raw = err instanceof Error ? err.message : String(err);
  const hostName = rpcHostLabel(host.url);
  const status = statusOfError(err, raw);
  const lines = raw.split(/\r?\n/).map((part) => part.trim()).filter((part) => part !== '');
  const detail = lines.find((part) => /^Details:/i.test(part))?.replace(/^Details:\s*/i, '');
  const firstLine = lines.find((part) => !/^(URL|Request body|Version|Headers|Status):/i.test(part));
  const chosen = detail ?? firstLine ?? raw;
  const withoutUrl = chosen.split(host.url).join(hostName).split(host.url.replace(/\/$/, '')).join(hostName);
  const short = redactSecrets(withoutUrl).slice(0, 200);
  const chainText = errorChain(err)
    .map((item) => (item instanceof Error ? `${item.name} ${item.message}` : String(item)))
    .join(' ');
  const text = `${raw} ${chainText}`.toLowerCase();
  if (status === 429 || /rate.?limit|too many requests/.test(text)) {
    return { kind: 'rate-limit', status: status ?? 429, message: `HTTP 429 rate-limited${short === '' ? '' : `: ${short}`}` };
  }
  if (status !== undefined && status >= 500) {
    return { kind: 'server', status, message: `HTTP ${status}${short === '' ? '' : `: ${short}`}` };
  }
  if (/timeout|timed out|took too long|aborted|timeouterror/.test(text)) {
    return { kind: 'timeout', status, message: `timeout${short === '' ? '' : `: ${short}`}` };
  }
  if (
    /method.*(?:does not exist|not exist|not available|not found|not supported|unsupported)|is not available|method not found|unsupported method/.test(
      text,
    )
  ) {
    return { kind: 'method-unavailable', status, message: `method not available${short === '' ? '' : `: ${short}`}` };
  }
  if (/socket|websocket|econnrefused|econnreset|closed/.test(text)) {
    return { kind: 'socket', status, message: `socket closed${short === '' ? '' : `: ${short}`}` };
  }
  if (status !== undefined) {
    return { kind: 'http', status, message: `HTTP ${status}${short === '' ? '' : `: ${short}`}` };
  }
  return { kind: 'error', status, message: short === '' ? 'host error' : short };
}

/**
 * The proactive RPC host router: one token bucket per host, a safety margin, a
 * cooldown with growing backoff on any host error, and an ordered host list.
 *
 * Before a request is sent a token is reserved. A host whose bucket is below
 * its safety margin is skipped for the next host in the list; when every host
 * is below its margin the request waits for the earliest token instead of
 * exceeding a budget. Any host error (HTTP 429, 5xx, timeout, method not
 * available, socket close) cools that host at once and the next host is tried
 * without a retry on the bad host. A 429 is marked rate-limited immediately.
 * When every host is in cooldown the call fails loudly as RPC FAILED, never as
 * zero.
 */
export class RpcHostRouter {
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly write: RpcBudgetLog;
  private readonly budgets: Readonly<Record<string, Partial<HostBudget>>> | undefined;
  private readonly baseCooldownMs: number;
  private readonly maxCooldownMs: number;
  private readonly deathLoopPolicy: Partial<DeathLoopPolicy> | undefined;
  private readonly loopHistory: LoopEvent[] = [];
  private readonly states = new Map<string, HostState>();
  private readonly order: RpcHost[] = [];
  private readonly rateBudget: RateBudgetController;

  constructor(options: RpcBudgetOptions) {
    if (options.hosts.length === 0) throw new Error('no RPC hosts configured for the budget router');
    this.now = options.now ?? (() => Date.now());
    this.sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
    this.write = options.log ?? defaultBudgetLog;
    this.budgets = options.budgets;
    this.baseCooldownMs = options.baseCooldownMs ?? 2_000;
    this.maxCooldownMs = options.maxCooldownMs ?? 60_000;
    this.deathLoopPolicy = options.deathLoop;
    if (this.baseCooldownMs < 0) throw new Error('RPC host cooldown must not be negative');
    if (this.maxCooldownMs < this.baseCooldownMs) throw new Error('RPC max cooldown must not be below the base cooldown');
    const seen = new Set<string>();
    const baseRate = loadRateBudgetConfig();
    const rows: RateHost[] = [];
    const rowIds = new Set<string>();
    for (const host of options.hosts) {
      const key = rpcHostLabel(host.url);
      if (seen.has(key)) continue;
      seen.add(key);
      const budget = hostBudgetFor(host.url, this.budgets);
      if (!(budget.steadyPerSec > 0)) throw new Error(`RPC host ${key} steady rate must be positive`);
      if (!Number.isInteger(budget.burst) || budget.burst < 1) throw new Error(`RPC host ${key} burst must be a positive integer`);
      if (!Number.isInteger(budget.margin) || budget.margin < 0 || budget.margin >= budget.burst) {
        throw new Error(`RPC host ${key} safety margin must be at least 0 and below the burst`);
      }
      const existing = baseRate.hosts.find((row) => row.host.toLowerCase() === key.toLowerCase());
      const override = this.budgets?.[key];
      let row: RateHost;
      if (override !== undefined) {
        row = {
          id: existing?.id ?? `router-${key}`,
          host: existing?.host ?? key,
          calledFor: existing?.calledFor ?? 'explicit test host budget',
          kind: existing?.kind ?? 'rpc',
          limit: 100000,
          unit: 'calls per second (explicit test budget)',
          windowSeconds: 1,
          limitStatus: 'OK',
          limitNote: override.documented ?? budget.documented,
          sourceUrl: existing?.sourceUrl ?? 'https://example.test/explicit-budget',
          sourceReadAt: existing?.sourceReadAt ?? '2026-12-26',
          headroomPct: 0,
          budgetPerMinute: Math.max(0.0001, budget.steadyPerSec * 60),
          callCost: 1,
          costUnit: 'call',
          liveState: existing?.liveState ?? 'explicit test budget',
          fallbacks: [],
          burst: Math.max(1, budget.burst - budget.margin),
          margin: 0,
        };
      } else if (existing !== undefined) {
        row = { ...existing };
      } else {
        row = {
          id: `router-${key}`,
          host: key,
          calledFor: 'unlisted RPC host',
          kind: 'rpc',
          limit: null,
          unit: 'not documented',
          windowSeconds: 60,
          limitStatus: 'FAILED',
          limitNote: 'host is not in config/rate-budget.json; missing limit is FAILED, never guessed',
          sourceUrl: 'https://example.test/unlisted',
          sourceReadAt: '2026-12-26',
          headroomPct: 20,
          budgetPerMinute: 0,
          callCost: 1,
          costUnit: 'call',
          liveState: 'FAILED: host not listed in the shared rate table',
          fallbacks: [],
        };
      }
      if (!rowIds.has(row.id)) {
        rowIds.add(row.id);
        rows.push(row);
      }
      this.states.set(key, {
        key,
        name: key,
        budget,
        failures: 0,
        cooldownUntil: 0,
      });
    }
    // Only hosts this router actually carries may appear as fallbacks; a copied
    // fallback outside this subset would fail validation even though the full
    // repository table is valid.
    const routerRows = rows.map((row) => ({ ...row, fallbacks: row.fallbacks.filter((id) => rowIds.has(id)) }));
    const routerConfig: RateBudgetConfig = {
      schema: 'rate-budget/v1',
      readAt: baseRate.readAt,
      defaults: baseRate.defaults,
      hosts: routerRows,
      jobs: [{ id: 'rpc-router', description: 'RPC host router reads', hosts: routerRows.map((row) => row.id) }],
    };
    this.rateBudget = new RateBudgetController(routerConfig, {
      now: this.now,
      sleep: this.sleep,
      onEvent: (event) => {
        if (event.kind === 'rate-limit' || event.kind === 'down' || event.kind === 'refused') this.write('warn', event.message);
      },
    });
    // Keep every host URL in order, but skip a duplicate URL for the same key
    // and kind only when it would send to the identical endpoint twice.
    const urls = new Set<string>();
    for (const host of options.hosts) {
      const urlKey = `${host.kind}:${host.url}`;
      if (urls.has(urlKey)) continue;
      urls.add(urlKey);
      this.order.push(host);
    }
  }

  /** Host names in the order the router tries them. */
  get hostNames(): readonly string[] {
    return [...new Set(this.order.map((host) => rpcHostLabel(host.url)))];
  }

  /** Calls left in a host's minute budget, for a test or a status line. */
  tokensOf(url: string): number {
    const hostId = this.rateBudget.hostIdFor(url);
    if (hostId === undefined) return 0;
    return this.rateBudget.snapshot().hosts.find((row) => row.id === hostId)?.callsLeftMinute ?? 0;
  }

  /** True when every configured host is inside its cooldown window. */
  allCooling(): boolean {
    const now = this.now();
    for (const state of this.states.values()) {
      if (now >= state.cooldownUntil) return false;
    }
    return true;
  }

  async request<T>(args: RpcTransportArgs, options?: { signal?: AbortSignal }): Promise<T> {
    const method = args.method;
    const attempted = new Set<string>();
    const failures: string[] = [];
    for (let guard = 0; guard < 10_000; guard += 1) {
      const now = this.now();
      let pick: { host: RpcHost; state: HostState; lease: RateBudgetLease } | undefined;
      let waitMs = Number.POSITIVE_INFINITY;
      let remaining = false;
      for (const host of this.order) {
        const state = this.states.get(rpcHostLabel(host.url));
        if (state === undefined || attempted.has(state.key)) continue;
        if (now < state.cooldownUntil) {
          failures.push(`${state.name}: host is in cooldown for ${state.cooldownUntil - now} ms`);
          attempted.add(state.key);
          continue;
        }
        const hostId = this.rateBudget.hostIdFor(host.url) ?? `router-${state.key}`;
        const reserved = this.rateBudget.tryLease(hostId, 'rpc-router');
        if (reserved.ok) {
          remaining = true;
          pick = { host, state, lease: reserved.lease };
          break;
        }
        const wait = reserved.waitMs;
        if (wait === null) {
          failures.push(`${state.name}: ${reserved.reason}`);
          attempted.add(state.key);
          continue;
        }
        remaining = true;
        if (wait < waitMs) waitMs = wait;
      }
      if (pick !== undefined) {
        try {
          const result = await pick.host.transport.request(args, options);
          this.rateBudget.recordSuccess(pick.lease);
          this.recordSuccess(pick.state, pick.host);
          return result as T;
        } catch (err) {
          if (isRevertError(err)) {
            this.rateBudget.recordSuccess(pick.lease);
            this.recordSuccess(pick.state, pick.host);
            throw err;
          }
          const failure = classifyHostFailure(err, pick.host);
          const failedAt = this.now();
          const cooldownMs = this.recordFailure(pick.state, pick.host, failure, failedAt);
          this.rateBudget.recordOutcome(
            pick.lease,
            failure.kind === 'rate-limit'
              ? { limitError: true, status: failure.status ?? 429, backoffMs: cooldownMs, detail: failure.message }
              : { down: true, backoffMs: cooldownMs, detail: failure.message },
          );
          failures.push(`${pick.state.name}: ${failure.message}`);
          attempted.add(pick.state.key);
          const nextHost = this.order.find((candidate) => {
            const candidateState = this.states.get(rpcHostLabel(candidate.url));
            return (
              candidateState !== undefined &&
              candidateState.key !== pick.state.key &&
              !attempted.has(candidateState.key) &&
              failedAt >= candidateState.cooldownUntil
            );
          });
          if (nextHost !== undefined) {
            const candidate: LoopEvent = {
              at: failedAt,
              key: 'rpc_fallback',
              signature: `${pick.state.key}:${failure.kind}`,
              from: pick.state.name,
              to: rpcHostLabel(nextHost.url),
            };
            // One request may fall through every configured host once; a storm
            // is many transitions, while a repeated pair or repeated failure
            // signature is caught by the shared bounce and same-signature rules.
            const verdict = detectActionLoop(this.loopHistory, candidate, {
              maxEvents: 100,
              ...this.deathLoopPolicy,
            });
            if (verdict.detected) {
              const message = `RPC ${method} FAILED: ${verdict.message}; fallback stopped and no zero is returned`;
              this.write('error', message);
              throw new RpcDeathLoopError(method, message, [pick.state.name], verdict.code ?? 'fallback_bounce');
            }
            const kept = pruneLoopHistory(this.loopHistory, failedAt);
            this.loopHistory.length = 0;
            this.loopHistory.push(...kept, candidate);
          }
          continue;
        }
      }
      if (!remaining || !Number.isFinite(waitMs)) {
        const cooling = this.describeCooling(now);
        const detail = failures.length === 0 ? 'no host could be selected' : failures.join('; ');
        const message =
          `RPC ${method} FAILED: every RPC host is in cooldown (${cooling === '' ? 'none' : cooling}); ` +
          `no request was sent and no zero is returned; ${detail}`;
        this.write('error', message);
        throw new RpcBudgetError(
          method,
          message,
          [...this.states.values()].filter((state) => state.cooldownUntil > now).map((state) => state.name),
        );
      }
      await this.sleep(Math.max(1, Math.ceil(waitMs)));
    }
    const message = `RPC ${method} FAILED: the host budget loop did not finish; no zero is returned`;
    this.write('error', message);
    throw new RpcBudgetError(method, message, []);
  }

  /** One line naming every host currently in cooldown and its remaining time. */
  describeCooling(now: number = this.now()): string {
    return [...this.states.values()]
      .filter((state) => state.cooldownUntil > now)
      .map((state) => `${state.name} (${state.cooldownUntil - now} ms left)`)
      .join(', ');
  }

  private recordSuccess(state: HostState, host: RpcHost): void {
    if (state.failures > 0) {
      this.write('warn', `rpc host recovered: host=${state.name} after ${state.failures} failure(s) via ${host.kind}`);
    }
    state.failures = 0;
    state.cooldownUntil = 0;
    this.loopHistory.length = 0;
  }

  private recordFailure(state: HostState, host: RpcHost, failure: HostFailure, now: number): number {
    state.failures += 1;
    const cooldownMs = Math.min(this.maxCooldownMs, this.baseCooldownMs * 2 ** (state.failures - 1));
    state.cooldownUntil = now + cooldownMs;
    const next = this.order.find((candidate) => {
      const candidateState = this.states.get(rpcHostLabel(candidate.url));
      return candidateState !== undefined && candidateState.key !== state.key && now >= candidateState.cooldownUntil;
    });
    const nextName = next === undefined ? undefined : rpcHostLabel(next.url);
    const nextText = nextName === undefined ? 'no host left out of cooldown' : `moving to next host ${nextName}`;
    this.write(
      'warn',
      `rpc host in cooldown: host=${state.name} kind=${failure.kind}${failure.status === undefined ? '' : ` status=${failure.status}`} ` +
        `via=${host.kind} cooldown=${cooldownMs}ms failures=${state.failures} error=${failure.message}; ${nextText}`,
    );
    return cooldownMs;
  }
}

function defaultBudgetLog(level: 'warn' | 'error', line: string): void {
  if (level === 'error') log.error(line);
  else log.warn(line);
}

/** Runtime hooks for the RPC transport; production uses the real clock and fetch. */
export interface RpcRuntimeOptions {
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  fetchImpl?: typeof fetch;
  log?: RpcBudgetLog;
  budgets?: Readonly<Record<string, Partial<HostBudget>>>;
  baseCooldownMs?: number;
  maxCooldownMs?: number;
}

/** One shared router per config object, so read and wallet clients share buckets. */
const sharedRouters = new WeakMap<Config, RpcHostRouter>();

function routerFor(cfg: Config, hosts: readonly RpcHost[], runtime: RpcRuntimeOptions): RpcHostRouter {
  const isolated =
    runtime.now !== undefined ||
    runtime.sleep !== undefined ||
    runtime.fetchImpl !== undefined ||
    runtime.log !== undefined ||
    runtime.budgets !== undefined ||
    runtime.baseCooldownMs !== undefined ||
    runtime.maxCooldownMs !== undefined;
  if (!isolated) {
    const existing = sharedRouters.get(cfg);
    if (existing !== undefined) return existing;
  }
  const router = new RpcHostRouter({
    hosts,
    now: runtime.now,
    sleep: runtime.sleep,
    log: runtime.log ?? defaultBudgetLog,
    budgets: runtime.budgets,
    baseCooldownMs: runtime.baseCooldownMs,
    maxCooldownMs: runtime.maxCooldownMs,
  });
  if (!isolated) sharedRouters.set(cfg, router);
  return router;
}

function budgetedTransport(router: RpcHostRouter): Transport {
  const request: EIP1193RequestFn = async (args, options) => {
    const result = await router.request(args, options);
    return result as never;
  };
  return () =>
    createTransport({
      key: 'rpc-budget',
      name: 'RPC budget',
      type: 'rpc-budget',
      retryCount: 0,
      request,
    });
}

function transport(cfg: Config, timeout: number, chain: Chain, runtime: RpcRuntimeOptions = {}) {
  const endpoints = cfg.rpcUrls.map((url) =>
    http(url, {
      retryCount: 0,
      retryDelay: 0,
      timeout,
      ...(runtime.fetchImpl === undefined ? {} : { fetchFn: runtime.fetchImpl }),
    }),
  );
  const first = endpoints[0];
  if (first === undefined) throw new Error('no RPC endpoints configured');
  // A websocket removes the poll interval (and the HTTP round trip) from every
  // read, which is worth a block on a 200ms chain. The HTTP endpoints stay
  // behind it, so a dropped socket degrades to polling instead of stopping the
  // keeper; `rank: false` keeps that order instead of re-sorting by latency.
  if (cfg.wsRpcUrl !== undefined) {
    const primaryWs = guardedWebSocket(cfg.wsRpcUrl);
    const wsUrls: string[] = [cfg.wsRpcUrl];
    for (const url of cfg.wsRpcUrls ?? []) {
      if (url !== cfg.wsRpcUrl && !wsUrls.includes(url)) wsUrls.push(url);
    }
    const wsHosts: RpcHost[] = [
      { url: cfg.wsRpcUrl, kind: 'ws', transport: primaryWs({ chain, retryCount: 0, timeout }) },
      ...wsUrls.slice(1).map((url) => ({
        url,
        kind: 'ws' as const,
        transport: guardedWebSocket(url)({ chain, retryCount: 0, timeout }),
      })),
    ];
    const hosts: RpcHost[] = [
      ...wsHosts,
      ...endpoints.map((make, index) => ({
        url: cfg.rpcUrls[index] ?? '',
        kind: 'http' as const,
        transport: make({ chain, retryCount: 0, timeout }),
      })),
    ];
    return budgetedTransport(routerFor(cfg, hosts, runtime));
  }
  const hosts: RpcHost[] = endpoints.map((make, index) => ({
    url: cfg.rpcUrls[index] ?? '',
    kind: 'http' as const,
    transport: make({ chain, retryCount: 0, timeout }),
  }));
  return budgetedTransport(routerFor(cfg, hosts, runtime));
}

/**
 * The websocket host pool: the same cooldown rule for the subscription lanes.
 *
 * A host whose socket closes or errors repeatedly (closeThreshold consecutive
 * failures with no real frame in between) goes into cooldown with growing
 * backoff and the next host's socket is used at once. A rate-limit refusal on
 * the socket cools the host immediately. When every host is in cooldown the
 * pool says FAILED loudly and never reports the lane healthy.
 */
export interface WsHostPoolOptions {
  urls: readonly string[];
  now: () => number;
  baseCooldownMs?: number;
  maxCooldownMs?: number;
  closeThreshold?: number;
  log?: RpcBudgetLog;
  /** Window for repeated socket failures; defaults to 60 seconds. */
  failureWindowMs?: number;
  /** Same-host failures inside the window before a death loop is declared; default 3. */
  maxSameFailure?: number;
  /** Alternating fallback transitions inside the window before a bounce is declared; default 3. */
  maxBounces?: number;
}

export interface WsHostFailureResult {
  readonly url: string | undefined;
  readonly host: string;
  readonly nextUrl: string | undefined;
  readonly nextHost: string | undefined;
  readonly delayMs: number;
  readonly cooling: boolean;
  readonly cooldownMs: number;
  readonly allCooling: boolean;
  readonly readyInMs: number;
  readonly deathLoop?: { readonly code: DeathLoopCode; readonly message: string };
}

export class WsHostPool {
  private readonly urls: string[];
  private readonly now: () => number;
  private readonly baseCooldownMs: number;
  private readonly maxCooldownMs: number;
  private readonly closeThreshold: number;
  private readonly write: RpcBudgetLog;
  private readonly failureWindowMs: number;
  private readonly maxSameFailure: number;
  private readonly maxBounces: number;
  private readonly failures = new Map<string, number>();
  private readonly cooldownUntil = new Map<string, number>();
  private readonly failureHistory: LoopEvent[] = [];
  private lastFailedHost: string | undefined;
  private stopped = false;

  constructor(options: WsHostPoolOptions) {
    const urls: string[] = [];
    for (const raw of options.urls) {
      const url = raw.trim();
      if (url !== '' && !urls.includes(url)) urls.push(url);
    }
    this.urls = urls;
    this.now = options.now;
    this.baseCooldownMs = options.baseCooldownMs ?? 1_000;
    this.maxCooldownMs = options.maxCooldownMs ?? 60_000;
    this.closeThreshold = options.closeThreshold ?? 2;
    this.write = options.log ?? defaultBudgetLog;
    this.failureWindowMs = options.failureWindowMs ?? 60_000;
    this.maxSameFailure = options.maxSameFailure ?? 3;
    this.maxBounces = options.maxBounces ?? 3;
    if (this.baseCooldownMs < 0) throw new Error('websocket host cooldown must not be negative');
    if (this.closeThreshold < 1) throw new Error('websocket close threshold must be at least 1');
    if (!Number.isInteger(this.maxSameFailure) || this.maxSameFailure < 1) {
      throw new Error('websocket death-loop maxSameFailure must be a positive integer');
    }
    if (!Number.isInteger(this.maxBounces) || this.maxBounces < 1) {
      throw new Error('websocket death-loop maxBounces must be a positive integer');
    }
  }

  get endpoints(): readonly string[] {
    return this.urls;
  }

  /** True when a death loop stopped this socket pool until a real frame clears it. */
  get loopStopped(): boolean {
    return this.stopped;
  }

  /** The first host not in cooldown, or undefined when every host is cooling. */
  current(): string | undefined {
    if (this.stopped) return undefined;
    const now = this.now();
    return this.urls.find((url) => {
      const until = this.cooldownUntil.get(rpcHostLabel(url));
      return until === undefined || now >= until;
    });
  }

  /** True when every configured socket host is in cooldown. */
  allCooling(): boolean {
    return this.current() === undefined;
  }

  /** One line naming every cooling socket host and its remaining time. */
  describeCooling(now: number = this.now()): string {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const url of this.urls) {
      const host = rpcHostLabel(url);
      if (seen.has(host)) continue;
      seen.add(host);
      const until = this.cooldownUntil.get(host);
      if (until !== undefined && until > now) out.push(`${host} (${until - now} ms left)`);
    }
    return out.join(', ');
  }

  /** How long until the earliest cooled host is available again. */
  readyInMs(now: number = this.now()): number {
    let soonest = Number.POSITIVE_INFINITY;
    for (const url of this.urls) {
      const until = this.cooldownUntil.get(rpcHostLabel(url));
      if (until === undefined) return 0;
      const left = Math.max(0, until - now);
      if (left < soonest) soonest = left;
    }
    return Number.isFinite(soonest) ? soonest : 0;
  }

  /** A real frame proved the socket works: clear its failure count, cooldown and loop history. */
  success(url: string): void {
    const host = rpcHostLabel(url);
    this.failures.delete(host);
    this.cooldownUntil.delete(host);
    this.failureHistory.length = 0;
    this.lastFailedHost = undefined;
    this.stopped = false;
  }

  /**
   * Record one socket close or error. Below closeThreshold the same host is
   * retried after the growing backoff. At the threshold the host is cooled and
   * the next host is selected at once (delay 0); with no other host the pool
   * waits for the earliest cooldown end and reports FAILED loudly.
   */
  fail(url: string, reason: string, immediate = false): WsHostFailureResult {
    const now = this.now();
    const host = rpcHostLabel(url);
    const previous = this.lastFailedHost;
    const candidate: LoopEvent = {
      at: now,
      key: 'websocket',
      signature: `${host}:${reason}`,
      ...(previous !== undefined && previous !== host ? { from: previous } : {}),
      to: host,
    };
    const verdict = detectActionLoop(this.failureHistory, candidate, {
      windowMs: this.failureWindowMs,
      maxSameSignature: this.maxSameFailure,
      maxEvents: 1_000,
      maxBounces: this.maxBounces,
    });
    const kept = pruneLoopHistory(this.failureHistory, now, Math.max(this.failureWindowMs, 60_000));
    this.failureHistory.length = 0;
    this.failureHistory.push(...kept, candidate);
    this.lastFailedHost = host;
    if (verdict.detected) {
      this.stopped = true;
      for (const entry of this.urls) this.cooldownUntil.set(rpcHostLabel(entry), now + this.maxCooldownMs);
      this.write(
        'error',
        `websocket DEATH LOOP: ${verdict.message}; stopped retrying until a real frame or a person clears it`,
      );
    }
    const failures = (this.failures.get(host) ?? 0) + 1;
    this.failures.set(host, failures);
    const cooldownMs = Math.min(this.maxCooldownMs, this.baseCooldownMs * 2 ** (failures - 1));
    const cooling = immediate || failures >= this.closeThreshold;
    if (cooling) {
      this.cooldownUntil.set(host, now + cooldownMs);
      this.write(
        'warn',
        `websocket host in cooldown: host=${host} cooldown=${cooldownMs}ms failures=${failures}${immediate ? ' immediate' : ''} reason=${reason}`,
      );
    }
    const available = this.current();
    let nextUrl: string | undefined;
    let delayMs: number;
    let readyInMs = 0;
    let allCooling = false;
    if (available !== undefined) {
      nextUrl = available;
      const nextHost = rpcHostLabel(available);
      delayMs = cooling && nextHost !== host ? 0 : cooldownMs;
    } else {
      allCooling = true;
      readyInMs = this.readyInMs(now);
      const soonest = this.urls.find((candidate) => {
        const until = this.cooldownUntil.get(rpcHostLabel(candidate));
        return until !== undefined && Math.max(0, until - now) === readyInMs;
      });
      nextUrl = soonest ?? this.urls[0];
      delayMs = readyInMs;
      this.write(
        'error',
        `websocket FAILED: every websocket host is in cooldown (${this.describeCooling(now) === '' ? 'none' : this.describeCooling(now)}); ` +
          `waiting ${delayMs} ms, never treating the socket as healthy`,
      );
    }
    return {
      url,
      host,
      nextUrl,
      nextHost: nextUrl === undefined ? undefined : rpcHostLabel(nextUrl),
      delayMs,
      cooling,
      cooldownMs,
      allCooling,
      readyInMs,
      ...(verdict.detected
        ? { deathLoop: { code: verdict.code ?? 'same_failure_no_change', message: verdict.message } }
        : {}),
    };
  }
}

/** True when a socket JSON-RPC error message reports a rate limit. */
export function looksRateLimited(message: string): boolean {
  return /rate.?limit|too many requests|\b429\b/i.test(message);
}

/** The viem chain for the configured id, so every client signs on the right one. */
function chainOf(cfg: Config) {
  return chainEntry(cfg.chainId ?? BASE_CHAIN_ID).viemChain;
}

export function createClient(cfg: Config, runtime: RpcRuntimeOptions = {}) {
  const chain = chainOf(cfg);
  return createPublicClient({
    chain,
    transport: transport(cfg, 20_000, chain, runtime),
    batch: { multicall: true },
    // Base seals a block every 200ms; a 4s (viem default) poll would make the
    // watchlist miss ~20 blocks and the receipt wait needlessly slow. Ethereum
    // mainnet seals every 12s, so the Base cadence there is 48 wasted polls.
    pollingInterval: chain.id === BASE_CHAIN_ID ? 250 : 4_000,
  });
}

/**
 * The write transport for one chain. Mainnet uses the single Flashbots Protect
 * endpoint and never falls back to a public RPC; every other chain keeps its
 * configured transport. Reads never use this function.
 */
export function createWriteTransport(
  cfg: Config,
  timeout = 30_000,
  chain: Chain = chainOf(cfg),
  runtime: RpcRuntimeOptions = {},
): Transport {
  if (cfg.chainId === ETHEREUM_CHAIN_ID) return mainnetWriteTransport(timeout, runtime.fetchImpl);
  return transport(cfg, timeout, chain, runtime);
}

export function createWallet(cfg: Config, runtime: RpcRuntimeOptions = {}) {
  if (cfg.privateKey === undefined) throw new Error('PRIVATE_KEY is required to build a wallet');
  const account = privateKeyToAccount(cfg.privateKey);
  const chain = chainOf(cfg);
  return createWalletClient({
    account,
    chain,
    transport: createWriteTransport(cfg, 30_000, chain, runtime),
  });
}

export type KeeperClient = ReturnType<typeof createClient>;
export type KeeperWallet = ReturnType<typeof createWallet>;

/**
 * Closes the viem WebSocket sockets cached for one URL.
 *
 * viem's webSocket transport keeps its socket open and runs a ref'd 30 s
 * keep-alive interval, so a keeper whose loop stopped still never exited: it
 * held state/keeper.lock and the next start was refused as a second keeper.
 * Closing the cached client ends that interval and the socket, so the event loop
 * empties, the exit handler releases the lock and the process ends. Only a
 * cached client is closed: a keeper that read over HTTP only opens nothing here.
 */
export function closeRpcSockets(
  url: string | undefined,
  cache: { values(): Iterable<CachedSocketClient> } = socketClientCache,
): number {
  if (url === undefined) return 0;
  let closed = 0;
  for (const client of [...cache.values()]) {
    if (client.url !== url) continue;
    client.close();
    closed += 1;
  }
  return closed;
}
