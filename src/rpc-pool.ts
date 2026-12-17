/**
 * One RPC client for every read: one request at a time, a host order, and the
 * host that answered remembered on the result.
 *
 * Four facts about real endpoints shape this module, and each one is a test:
 *
 * 1. **A batch is not free.** `https://base.drpc.org` answers a single call and
 *    returns `403 Forbidden` for a JSON array of two. So this client never sends
 *    an array: `requestMany` splits into single requests.
 * 2. **A plan is proven, not assumed.** A dRPC host with a key may be on a paid
 *    tier, but a key is not a plan. The first paid-only method is tried; if the
 *    host refuses for a tier reason, it is marked `logs: false` for the rest of
 *    the run, one event records what it said, and the next host answers.
 * 3. **A host can be up and still unable to serve a method.** A keyless dRPC
 *    host does not serve `eth_getLogs`, the filter methods or `debug_*`, so those
 *    calls skip it instead of failing the run.
 * 4. **The host that answered is part of the result.** A plan must never claim a
 *    host that did not verify it, so every answer carries its host and the pool
 *    remembers the last one.
 *
 * Nothing here signs, sends or holds a key. The URL is never printed: a paid
 * endpoint carries its key in the path, and the host alone is what a log gets.
 */

export type PoolFetch = (input: string, init: RequestInit) => Promise<Pick<Response, 'status' | 'text'>>;

export interface RpcPoolOptions {
  env?: NodeJS.ProcessEnv;
  /**
   * A host name (or URL) to try before the fixed order. Self-repair writes its
   * choice to a state file and starts the next pool with it first, so a switch is
   * a measurement of the new host rather than a hope.
   */
  first?: string;
  fetchImpl?: PoolFetch;
  /** A slow host must not hold the caller forever. */
  timeoutMs?: number;
  /** One call per event, never per attempt. */
  onEvent?: (event: PoolEvent) => void;
  /**
   * An explicit host list for this chain, used instead of the Base defaults.
   * Self-repair probes the chain the keeper runs on, not always Base.
   */
  urls?: readonly string[];
}

export interface RpcAnswer<T> {
  value: T;
  /** Host only, never the full URL: the path can carry a key. */
  host: string;
}

/** What a host refused, or was proven to serve. One event per discovery. */
export interface PoolEvent {
  kind: 'logs-allowed' | 'logs-refused';
  host: string;
  message: string;
}

export interface HostEntry {
  url: string;
  /** Host only, safe to print. */
  name: string;
  /**
   * `yes` proven by an answer, `no` proven by a tier refusal (or known keyless),
   * `unknown` not tried yet. A keyed dRPC host starts `unknown`.
   */
  logs: 'yes' | 'no' | 'unknown';
}

/** dRPC's public host: reads yes, logs and filters no, on the free plan. */
export const DRPC_URL = 'https://base.drpc.org';
/** The keyless Base endpoint: logs yes, and the fallback for everything. */
export const PUBLICNODE_URL = 'https://base-rpc.publicnode.com';

const LOG_METHODS: readonly string[] = [
  'eth_getLogs',
  'eth_newFilter',
  'eth_getFilterChanges',
  'eth_getFilterLogs',
  'eth_newBlockFilter',
  'eth_newPendingTransactionFilter',
];

/** A paid-only method: logs, filters, and `debug_*`. */
function isPaidMethod(method: string): boolean {
  return LOG_METHODS.includes(method) || method.startsWith('debug_');
}

/** An error that names the tier or the plan is a refusal about the account. */
function isTierRefusal(message: string): boolean {
  return /(tier|plan|paid|subscri|upgrade)/i.test(message);
}

function nameOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    // strict: the value is not echoed; it can contain a key
    return 'an unparseable URL';
  }
}

/**
 * Whether a URL carries a credential. A paid endpoint puts it in the userinfo,
 * in a query parameter, or in a long path segment (`/v2/<32 chars>`). The public
 * `lb.drpc.live/base` path is four characters and is not a key.
 */
export function carriesKey(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    // strict: the value is not echoed; the caller reports an unparseable URL
    return false;
  }
  if (parsed.username !== '' || parsed.password !== '') return true;
  if (parsed.search !== '') return true;
  return parsed.pathname
    .split('/')
    .filter((part) => part !== '')
    .some((part) => part.length >= 16);
}

function isDrpc(url: string): boolean {
  const name = nameOf(url);
  return name.endsWith('drpc.org') || name.endsWith('drpc.live');
}

function entry(url: string): HostEntry {
  // Every dRPC host starts unknown, keyed or not: the plan is proven by the first
  // paid-only call, never guessed from a key or a provider page. A live keyless
  // read on 2026-12-12 answered eth_getLogs, which the free-tier page says it
  // does not serve, so the page is not the evidence.
  return { url, name: nameOf(url), logs: isDrpc(url) ? 'unknown' : 'yes' };
}

/**
 * The host order.
 *
 * 1. A `BASE_RPC_URL` that carries a key, in the order it lists them: the
 *    operator pays for it, so it goes first.
 * 2. `https://base.drpc.org`: first for reads that are not logs.
 * 3. `https://base-rpc.publicnode.com`: logs, and the fallback for everything.
 * 4. A keyless `BASE_RPC_URL`, last: an explicit endpoint is used, but it does
 *    not displace the defaults that are known to serve logs.
 */
export function hostOrder(env: NodeJS.ProcessEnv = process.env, first?: string): HostEntry[] {
  const listed = (env.BASE_RPC_URL ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '');

  const order: HostEntry[] = [];
  for (const url of listed) if (carriesKey(url)) order.push(entry(url));
  order.push(entry(DRPC_URL), entry(PUBLICNODE_URL));
  for (const url of listed) if (!carriesKey(url)) order.push(entry(url));

  const seen = new Set<string>();
  const unique = order.filter((host) => {
    if (seen.has(host.url)) return false;
    seen.add(host.url);
    return true;
  });
  return preferFirst(unique, first);
}

/**
 * A host order from an explicit URL list, for a chain that is not Base.
 * Nothing is added: the caller names every host, and duplicates are dropped.
 */
function hostOrderFromUrls(urls: readonly string[], first?: string): HostEntry[] {
  const seen = new Set<string>();
  const order: HostEntry[] = [];
  for (const raw of urls) {
    const url = raw.trim();
    if (url === '' || seen.has(url)) continue;
    seen.add(url);
    order.push(entry(url));
  }
  return preferFirst(order, first);
}

/**
 * Moves a host that was asked for to the front. A host that is not in the order
 * is not invented: the order stays as it is, and the caller reports that the
 * preference was not found.
 */
function preferFirst(order: HostEntry[], first?: string): HostEntry[] {
  if (first === undefined || first.trim() === '') return order;
  const wanted = order.filter((host) => host.name === first || host.url === first);
  return [...wanted, ...order.filter((host) => !wanted.includes(host))];
}

/** A revert is an answer from the chain, not a broken host. It is never retried. */
export class RpcRevertError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RpcRevertError';
  }
}

/** Every allowed host was skipped or failed. The message names hosts, not URLs. */
export class RpcPoolError extends Error {
  constructor(method: string, failures: readonly string[]) {
    super(
      failures.length === 0
        ? `no host serves ${method}`
        : `${method} failed on every allowed host: ${failures.join('; ')}`,
    );
    this.name = 'RpcPoolError';
  }
}

interface JsonRpcReply {
  result?: unknown;
  error?: { code?: number; message?: string };
}

type Attempt =
  | { kind: 'value'; value: unknown; message?: undefined }
  | { kind: 'revert'; error: string; message?: undefined }
  | { kind: 'retry'; error: string; message: string };

export class RpcPool {
  private readonly order: HostEntry[];
  private readonly fetchImpl: PoolFetch;
  private readonly timeoutMs: number;
  private readonly onEvent: ((event: PoolEvent) => void) | undefined;
  private readonly answered: string[] = [];
  private readonly recorded: PoolEvent[] = [];
  private last: string | undefined;
  private id = 0;

  constructor(options: RpcPoolOptions = {}) {
    this.order =
      options.urls !== undefined
        ? hostOrderFromUrls(options.urls, options.first)
        : hostOrder(options.env ?? process.env, options.first);
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.onEvent = options.onEvent;
  }

  /** The order this pool will try, host names only. */
  get hosts(): readonly HostEntry[] {
    return this.order;
  }

  /** The host that answered the most recent request. */
  get lastHost(): string | undefined {
    return this.last;
  }

  /** Every host that has answered, in order of first use. */
  get answeredHosts(): readonly string[] {
    return this.answered;
  }

  /** One event per plan discovery: a host proven to serve logs, or that refused. */
  get events(): readonly PoolEvent[] {
    return this.recorded;
  }

  /**
   * One call, one host, one JSON object on the wire.
   *
   * A paid-only method on a host with an unproven plan is tried once. A tier
   * refusal marks the host `logs: false`, records one event and moves on; success
   * marks it `logs: yes`. A revert is returned as a revert and never retried.
   */
  async request<T>(method: string, params: unknown[]): Promise<RpcAnswer<T>> {
    const paid = isPaidMethod(method);
    const failures: string[] = [];
    for (const host of this.order) {
      if (paid && host.logs === 'no') {
        failures.push(`${host.name} does not serve ${method} on this plan`);
        continue;
      }
      const attempt = await this.attempt(host, method, params);
      if (attempt.kind === 'value') {
        this.answer(host);
        if (paid && host.logs === 'unknown') {
          this.markPlan(host.name, 'yes');
          this.record({ kind: 'logs-allowed', host: host.name, message: `${method} answered` });
        }
        return { value: attempt.value as T, host: host.name };
      }
      if (attempt.kind === 'revert') {
        this.answer(host);
        throw new RpcRevertError(attempt.error);
      }
      if (paid && host.logs === 'unknown' && isTierRefusal(attempt.message)) {
        this.markPlan(host.name, 'no');
        this.record({
          kind: 'logs-refused',
          host: host.name,
          message: attempt.error.slice(0, 200),
        });
      }
      failures.push(`${host.name}: ${attempt.error}`);
    }
    throw new RpcPoolError(method, failures);
  }

  /**
   * Several calls, still never a batch: each one is its own request and its own
   * JSON object, sent one after another.
   */
  async requestMany<T>(calls: readonly { method: string; params: unknown[] }[]): Promise<RpcAnswer<T>[]> {
    const out: RpcAnswer<T>[] = [];
    for (const call of calls) out.push(await this.request<T>(call.method, call.params));
    return out;
  }

  private answer(host: HostEntry): void {
    this.last = host.name;
    if (!this.answered.includes(host.name)) this.answered.push(host.name);
  }

  private record(event: PoolEvent): void {
    this.recorded.push(event);
    this.onEvent?.(event);
  }

  /**
   * A plan belongs to the provider account, not to one URL: a keyed endpoint and
   * the public endpoint on the same host share it. One refusal, one event, and
   * every entry for that host stops being tried for the rest of the run.
   */
  private markPlan(name: string, logs: 'yes' | 'no'): void {
    for (const host of this.order) if (host.name === name) host.logs = logs;
  }

  private async attempt(host: HostEntry, method: string, params: unknown[]): Promise<Attempt> {
    this.id += 1;
    const body = JSON.stringify({ jsonrpc: '2.0', id: this.id, method, params });
    let status: number;
    let text: string;
    try {
      const response = await this.fetchImpl(host.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      status = response.status;
      text = await response.text();
    } catch (err) {
      // strict: the host failure is returned to the caller, which tries the next host
      const message = err instanceof Error ? err.message.split('\n')[0] ?? 'fetch failed' : String(err);
      return { kind: 'retry', error: message, message };
    }
    if (status < 200 || status >= 300) {
      // A body can name the plan ("paid tier only"); the URL is scrubbed first.
      const said = text.split(host.url).join(host.name).split('\n')[0]?.slice(0, 160) ?? '';
      return { kind: 'retry', error: `http ${status}${said === '' ? '' : `: ${said}`}`, message: said };
    }
    let reply: JsonRpcReply;
    try {
      reply = JSON.parse(text) as JsonRpcReply;
    } catch {
      // strict: an unparseable answer is a host failure, reported to the caller
      return { kind: 'retry', error: 'the answer was not JSON', message: 'the answer was not JSON' };
    }
    if (reply.error !== undefined) {
      const message = reply.error.message ?? 'unknown JSON-RPC error';
      if (reply.error.code === 3 || /revert/i.test(message)) return { kind: 'revert', error: message };
      return { kind: 'retry', error: message, message };
    }
    return { kind: 'value', value: reply.result };
  }
}
