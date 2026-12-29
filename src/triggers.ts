/**
 * The four triggers that make the keeper act on a head instead of polling late.
 *
 * Order, and why: the socket says a block exists, one Multicall3 read says who
 * is near the line at that block, the oracle says which asset moved so only the
 * accounts that hold it are re-read, and a rival's liquidation says which
 * account is gone.
 *
 * Four laws, each with a test in `tests/triggers.test.ts`:
 *
 * 1. **No trigger sends.** There is no key, no wallet and no send in this file.
 *    The existing send path stays the only sender.
 * 2. **A failed read is FAILED, never zero.** A failed multicall or log read is
 *    reported with its error, and the head is skipped. It is never recorded as
 *    "no accounts" or "no opportunities".
 * 3. **Off means the old path, not a stop.** A trigger that is switched off says
 *    so and the poller keeps its own schedule.
 * 4. **The numbers are measured.** Every head report carries the block, the
 *    accounts read, the count that is hot, and the wall-clock milliseconds the
 *    read took, taken from the clock around the call.
 * 5. **A crossing is handed over, not held.** The accounts at or below the arm
 *    threshold, and the accounts an oracle move re-reads, are pushed into the
 *    keeper's own `HotList` (`src/hot-list.ts`) with this block, and the keeper
 *    is woken. This file still holds no list of its own.
 */
import { oracleAbi } from './abi.js';
import { looksRateLimited, WsHostPool } from './chain.js';
import { formatScaled } from './health-exact.js';
import { crossedFromHead, type HotList } from './hot-list.js';
import {
  PUSH_HEARTBEAT_MS,
  PUSH_SILENCE_MS,
  poolEventTopics,
  pushBlindness,
  readPoolEvent,
  type PoolEvent,
  type PushHealth,
  type PushState,
} from './push-lane.js';
import {
  decodeEventLog,
  decodeFunctionResult,
  encodeFunctionData,
  parseAbi,
  parseAbiItem,
  toEventSelector,
  type Abi,
  type Address,
  type Hex,
} from 'viem';

/** Multicall3: one call for every watched account, on chain 1 and Base. */
export const MULTICALL3: Address = '0xcA11bde05977b3631167028862bE2a173976CA11';

export const multicall3Abi = parseAbi([
  'struct Call3 { address target; bool allowFailure; bytes callData; }',
  'function aggregate3(Call3[] calls) payable returns ((bool success, bytes returnData)[] returnData)',
]);

/** AaveOracle's own event: which asset was wired to which price source. */
export const assetSourceUpdatedEvent = parseAbiItem(
  'event AssetSourceUpdated(address indexed asset, address indexed source)',
);
/** A price source's event. The oracle is subscribed because on chain 1 its
 *  sources are aggregators that emit this; the asset comes from the map the
 *  `AssetSourceUpdated` logs build. */
export const answerUpdatedEvent = parseAbiItem(
  'event AnswerUpdated(int256 indexed current, uint256 indexed roundId, uint256 updatedAt)',
);
export const liquidationCallEvent = parseAbiItem(
  'event LiquidationCall(address indexed collateralAsset, address indexed debtAsset, address indexed user, uint256 debtToCover, uint256 liquidatedCollateralAmount, address liquidator, bool receiveAToken)',
);

/**
 * Why a websocket endpoint cannot be used, or `undefined` when it can.
 *
 * `new WebSocket('https://…')` does not mean "connect over https": the browser
 * and Node implementations treat a non-ws scheme as an error event, and a runner
 * that keeps reconnecting turns one wrong variable into a loop that opens and
 * closes a socket about once a second. An http(s) URL is therefore refused before
 * any socket is built, and the poller keeps its own schedule.
 */
export function socketUrlRefusal(url: string | undefined): string | undefined {
  if (url === undefined) return undefined;
  const trimmed = url.trim();
  if (trimmed === '') return 'the websocket URL is empty';
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('wss://') || lower.startsWith('ws://')) return undefined;
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(trimmed)?.[1]?.toLowerCase() ?? 'no scheme';
  return (
    `refusing the websocket endpoint: ${scheme} is not a websocket scheme. Use wss:// or ws:// ` +
    '(an https URL is an HTTP endpoint, not a subscription). The poller keeps its own schedule.'
  );
}

export interface TriggerFlags {
  socket: boolean;
  multicall: boolean;
  oracle: boolean;
  rival: boolean;
}

/** All four on: the point of the change is the mainnet keeper. */
export const DEFAULT_TRIGGER_FLAGS: TriggerFlags = {
  socket: true,
  multicall: true,
  oracle: true,
  rival: true,
};

function flag(env: NodeJS.ProcessEnv, name: string, fallback: boolean): boolean {
  const raw = env[name]?.trim().toLowerCase();
  if (raw === undefined || raw === '') return fallback;
  if (['1', 'true', 'yes', 'on'].includes(raw)) return true;
  if (['0', 'false', 'no', 'off'].includes(raw)) return false;
  throw new Error(`${name} must be true or false, got "${raw}"`);
}

export function triggerFlags(env: NodeJS.ProcessEnv = process.env): TriggerFlags {
  return {
    socket: flag(env, 'TRIGGER_SOCKET', DEFAULT_TRIGGER_FLAGS.socket),
    multicall: flag(env, 'TRIGGER_MULTICALL', DEFAULT_TRIGGER_FLAGS.multicall),
    oracle: flag(env, 'TRIGGER_ORACLE', DEFAULT_TRIGGER_FLAGS.oracle),
    rival: flag(env, 'TRIGGER_RIVAL', DEFAULT_TRIGGER_FLAGS.rival),
  };
}

export interface HeadReport {
  status: 'ok' | 'FAILED';
  block: number;
  accounts: number;
  accountsRead: number;
  hot: number;
  /** Accounts at or below the arm threshold that this read found. */
  crossed: { user: Address; healthFactor: number }[];
  /** Every successful account health read, for early warnings. */
  readings: HealthReading[];
  /**
   * The reserve prices that rode the same call, empty when no oracle was given.
   * A short list is a read that did not answer for those assets, never a move.
   */
  prices: HeadPrice[];
  ms: number;
  transport: 'ws' | 'poll';
  /** When this host saw the head, milliseconds since the epoch. */
  seenAt: number;
  /** Present only when `status` is FAILED. */
  error?: string;
}

export interface HealthReading {
  user: Address;
  healthFactor: number;
  debtUsd?: number;
  /** Exact raw values from getUserAccountData at the same block. */
  healthFactorRaw?: bigint;
  collateralBase?: bigint;
  debtBase?: bigint;
  liquidationThresholdBps?: bigint;
  block?: number;
}

/** One price an oracle answered inside the head call. */
export interface HeadPrice {
  asset: Address;
  price: bigint;
}

/**
 * One `aggregate3` for every watched account **and every reserve price**, at the
 * head block.
 *
 * The accounts go first and the prices after them, so the two decoders read one
 * answer by index and a block costs one request instead of two. `accounts` is
 * the split: the first `accounts` rows are `getUserAccountData`, the rest are
 * `getAssetPrice` on the oracle, in the order of `assets`.
 */
export function headMulticall(input: {
  pool: Address;
  users: readonly Address[];
  accountDataAbi: Abi;
  /** The oracle whose prices ride the same call, when one is given. */
  oracle?: Address;
  /** The reserves to price in the same call. Ignored without an oracle. */
  assets?: readonly Address[];
}): { to: Address; data: Hex; accounts: number } {
  const calls: { target: Address; allowFailure: boolean; callData: Hex }[] = input.users.map((user) => ({
    target: input.pool,
    allowFailure: true,
    callData: encodeFunctionData({
      abi: input.accountDataAbi,
      functionName: 'getUserAccountData',
      args: [user],
    }),
  }));
  if (input.oracle !== undefined) {
    for (const asset of input.assets ?? []) {
      calls.push({
        target: input.oracle,
        allowFailure: true,
        callData: encodeFunctionData({ abi: oracleAbi, functionName: 'getAssetPrice', args: [asset] }),
      });
    }
  }
  return {
    to: MULTICALL3,
    data: encodeFunctionData({ abi: multicall3Abi, functionName: 'aggregate3', args: [calls] }),
    accounts: input.users.length,
  };
}

/**
 * Decodes the health factors from the `aggregate3` answer.
 *
 * `limit` is the number of account rows: the price rows that follow them are a
 * different return shape, and decoding one as account data would throw.
 */
export interface DecodedHealthRow {
  success: boolean;
  healthFactor: bigint;
  debtUsd?: number;
  collateralBase?: bigint;
  debtBase?: bigint;
  liquidationThresholdBps?: bigint;
}

export function decodeHealthFactors(input: {
  raw: Hex;
  accountDataAbi: Abi;
  limit?: number;
}): DecodedHealthRow[] {
  const decoded = decodeFunctionResult({
    abi: multicall3Abi,
    functionName: 'aggregate3',
    data: input.raw,
  }) as readonly { success: boolean; returnData: Hex }[];
  const out: DecodedHealthRow[] = [];
  for (const row of decoded.slice(0, input.limit ?? decoded.length)) {
    if (!row.success) {
      out.push({ success: false, healthFactor: 0n });
      continue;
    }
    const account = decodeFunctionResult({
      abi: input.accountDataAbi,
      functionName: 'getUserAccountData',
      data: row.returnData,
    }) as readonly bigint[];
    const collateralBase = account[0] ?? 0n;
    const debtBase = account[1] ?? 0n;
    const liquidationThresholdBps = account[3] ?? 0n;
    const healthFactor = account[5] ?? 0n;
    out.push({
      success: true,
      healthFactor,
      debtUsd: parseFloat(formatScaled(debtBase, 8)),
      collateralBase,
      debtBase,
      liquidationThresholdBps,
    });
  }
  return out;
}

/**
 * The prices from the same answer, after the account rows.
 *
 * A row that failed, answered nothing or answered zero is dropped, never read as
 * a price of zero: the price watch then keeps its previous value for that asset
 * and reports no move, which is the difference between "no change" and "no
 * answer".
 */
export function decodeAssetPrices(input: {
  raw: Hex;
  assets: readonly Address[];
  from: number;
}): HeadPrice[] {
  if (input.assets.length === 0) return [];
  const decoded = decodeFunctionResult({
    abi: multicall3Abi,
    functionName: 'aggregate3',
    data: input.raw,
  }) as readonly { success: boolean; returnData: Hex }[];
  const out: HeadPrice[] = [];
  for (const [index, asset] of input.assets.entries()) {
    const row = decoded[input.from + index];
    if (row === undefined || !row.success || row.returnData === '0x') continue;
    let price: bigint;
    try {
      price = decodeFunctionResult({ abi: oracleAbi, functionName: 'getAssetPrice', data: row.returnData }) as bigint;
      // strict: a row that does not decode as getAssetPrice is dropped; the watch keeps its previous price and never reads it as zero
    } catch {
      // count it got, and the watch keeps its previous value for this asset
      continue;
    }
    if (price <= 0n) continue;
    out.push({ asset, price });
  }
  return out;
}

/**
 * One head, one call, one report.
 *
 * `FAILED` means the read did not happen: the caller skips the head. Zero hot
 * accounts is an `ok` report with `hot: 0`, and the two are different types of
 * answer on purpose.
 */
export async function readAccountsAtHead(input: {
  block: number;
  users: readonly Address[];
  pool: Address;
  accountDataAbi: Abi;
  call: (to: Address, data: Hex, block: bigint) => Promise<Hex>;
  now: () => number;
  transport: 'ws' | 'poll';
  seenAt: number;
  /** The keeper's arm threshold: at or below it, the account is handed over. */
  armHealthFactor: number;
  /** The oracle whose prices ride this same call, when one is given. */
  oracle?: Address;
  /** The reserves to price in this same call. */
  assets?: readonly Address[];
}): Promise<HeadReport> {
  const assets = input.oracle === undefined ? [] : (input.assets ?? []);
  const base: HeadReport = {
    status: 'FAILED',
    block: input.block,
    accounts: input.users.length,
    accountsRead: 0,
    hot: 0,
    crossed: [],
    readings: [],
    prices: [],
    ms: 0,
    transport: input.transport,
    seenAt: input.seenAt,
  };
  // Nothing to ask about: no account and no asset. One of either is a call.
  if (input.users.length === 0 && assets.length === 0) return { ...base, status: 'ok' };
  const started = input.now();
  try {
    const { to, data, accounts } = headMulticall({
      pool: input.pool,
      users: input.users,
      accountDataAbi: input.accountDataAbi,
      oracle: input.oracle,
      assets,
    });
    const raw = await input.call(to, data, BigInt(input.block));
    const rows = decodeHealthFactors({ raw, accountDataAbi: input.accountDataAbi, limit: accounts });
    const readings = rows.flatMap((row, index) => {
      const user = input.users[index];
      if (user === undefined || !row.success) return [];
      return [{
        user,
        healthFactor: parseFloat(formatScaled(row.healthFactor, 18)),
        debtUsd: row.debtUsd,
        healthFactorRaw: row.healthFactor,
        collateralBase: row.collateralBase,
        debtBase: row.debtBase,
        liquidationThresholdBps: row.liquidationThresholdBps,
        block: input.block,
      }];
    });
    return {
      ...base,
      status: 'ok',
      accountsRead: rows.length,
      hot: rows.filter((row) => row.success && row.healthFactor < 10n ** 18n).length,
      crossed: crossedFromHead({
        users: input.users,
        rows,
        armHealthFactor: input.armHealthFactor,
      }),
      readings,
      prices: decodeAssetPrices({ raw, assets, from: accounts }),
      ms: input.now() - started,
    };
  } catch (err) {
    return {
      ...base,
      ms: input.now() - started,
      error: err instanceof Error ? err.message.split('\n')[0] ?? 'read failed' : String(err),
    };
  }
}

/** Accounts that hold `asset`, from the map the keeper already keeps. */
export function accountsHolding(
  holdings: ReadonlyMap<Address, readonly Address[]>,
  asset: Address,
): Address[] {
  const wanted = asset.toLowerCase();
  const out: Address[] = [];
  for (const [user, assets] of holdings) {
    if (assets.some((held) => held.toLowerCase() === wanted)) out.push(user);
  }
  return out;
}

/** The asset an oracle log names, or undefined when the topic is not one. */
export function oracleAssetFromLog(log: { topics: readonly Hex[] }): Address | undefined {
  const topic = log.topics[0];
  const asset = log.topics[1];
  if (topic === undefined || asset === undefined) return undefined;
  const expected = toEventSelector(assetSourceUpdatedEvent);
  if (topic.toLowerCase() !== expected.toLowerCase()) return undefined;
  return `0x${asset.slice(-40)}` as Address;
}

export interface RivalTake {
  user: Address;
  liquidator: Address;
  txHash: Hex;
  block: number;
  debtToCover: string;
  seized: string;
  bonusBps: number;
  /** The bonus at the pool's rate, in the collateral asset's units. */
  profit: string;
  /** Gas price in gwei, or null when the transaction could not be read. */
  gasPriceGwei: string | null;
  at: string;
}

/**
 * The rival's take, decoded from its `LiquidationCall`.
 *
 * The bonus is a share of the debt's value paid on top, so the profit in the
 * seized asset is `seized * bonusBps / (10000 + bonusBps)`. A gas price that
 * could not be read is `null`, never `0`.
 */
export function rivalTake(input: {
  log: { address: Address; topics: Hex[]; data: Hex; transactionHash: Hex | null; blockNumber: bigint | null };
  bonusBps: number;
  gasPriceWei: bigint | null;
  at: string;
}): RivalTake {
  const decoded = decodeEventLog({
    abi: [liquidationCallEvent],
    eventName: 'LiquidationCall',
    topics: input.log.topics as [Hex, ...Hex[]],
    data: input.log.data,
  });
  const args = decoded.args;
  const bonus = BigInt(Math.max(0, input.bonusBps));
  const profit = (args.liquidatedCollateralAmount * bonus) / (10_000n + bonus);
  const gasPriceGwei =
    input.gasPriceWei === null
      ? null
      : formatScaled(input.gasPriceWei, 9).replace(/\.?0+$/, '');
  return {
    user: args.user,
    liquidator: args.liquidator,
    txHash: input.log.transactionHash ?? '0x',
    block: parseInt((input.log.blockNumber ?? 0n).toString(), 10),
    debtToCover: args.debtToCover.toString(),
    seized: args.liquidatedCollateralAmount.toString(),
    bonusBps: input.bonusBps,
    profit: profit.toString(),
    gasPriceGwei,
    at: input.at,
  };
}

/** One JSON line per rival take: the record the dashboard reads. */
export function missedLine(take: RivalTake): string {
  return `${JSON.stringify(take)}\n`;
}

/**
 * The runner: one socket, three subscriptions, reconnect with backoff.
 *
 * `connect` and `call` are injected, so a test drives a fake socket and a fake
 * RPC and no network is touched. There is no wallet parameter: nothing here can
 * sign.
 */
export interface TriggerSocket {
  onOpen(handler: () => void): void;
  onMessage(handler: (data: string) => void): void;
  onClose(handler: () => void): void;
  onError(handler: (message: string) => void): void;
  send(data: string): void;
  close(): void;
  /** True only when the socket is OPEN; a CONNECTING socket is not sent to. */
  isOpen?: () => boolean;
}

export interface TriggerTimers {
  setTimeout(handler: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
  now(): number;
}

export interface TriggerRunnerOptions {
  url: string | undefined;
  /** Additional websocket hosts in failover order; `url` is tried first. */
  urls?: readonly string[];
  connect: (url: string) => TriggerSocket;
  /**
   * One pool event: `Borrow`, `Repay`, `Withdraw`, `LiquidationCall` or `Supply`.
   * The account is the one whose position changed, already resolved.
   */
  onPoolEvent?: (event: PoolEvent) => void;
  /** A line that must be read: a dead socket, a refusal, backpressure. */
  loud?: (line: string) => void;
  /** A request on the socket this often, so silence becomes evidence. */
  heartbeatMs?: number;
  /** No frame for this long and the lane is blind, whatever it reports. */
  silenceMs?: number;
  pool: Address;
  oracle: Address;
  flags: TriggerFlags;
  users: () => readonly Address[];
  /** Accounts read first on every head, before the normal hot-list users. */
  priorityUsers?: () => readonly Address[];
  /** Accounts read fresh on every head alongside the priority and hot users (the 19 hot mainnet accounts). */
  everyBlockUsers?: () => readonly Address[];
  /** Current chain head for the startup priority check, before any head arrives. */
  currentBlock?: () => Promise<bigint>;
  accountDataAbi: Abi;
  call: (to: Address, data: Hex, block: bigint) => Promise<Hex>;
  gasPriceOf: (txHash: Hex) => Promise<bigint | null>;
  writeMissed: (line: string) => void;
  log: (line: string) => void;
  onHead?: (report: HeadReport) => void;
  /** Every successful health read on a head, so early warnings fire on the fast path. */
  onHealth?: (readings: readonly HealthReading[], block: number) => void;
  onOracleMove?: (asset: Address, accounts: readonly Address[], block: number) => void;
  onRival?: (take: RivalTake) => void;
  /** The keeper's hot list. A crossing is pushed here, never held in this file. */
  hot?: HotList;
  /**
   * The oracle's address and the reserves to price, so every head carries the
   * prices in the same `aggregate3`. Both absent means no price read rides a
   * head and the keeper reads the oracle on its own.
   */
  oracleForPrices?: Address;
  assets?: () => readonly Address[];
  /** The keeper's arm threshold; at or below it, an account is handed over. */
  armHealthFactor?: number;
  /** Called after a crossing is pushed, so the caller can wake the keeper. */
  onCross?: (crossed: readonly { user: Address; healthFactor: number }[], block: number, ms: number) => void;
  timers?: TriggerTimers;
  backoffMs?: number;
  maxBackoffMs?: number;
  /** The pool's liquidation bonus, in bps, used for the missed-opportunity profit. */
  bonusBps?: number;
}

/** The socket endpoint list: the primary URL first, then any extra hosts, deduplicated. */
function endpointList(primary: string | undefined, extra: readonly string[] | undefined): string[] {
  const out: string[] = [];
  for (const raw of [primary, ...(extra ?? [])]) {
    const url = raw?.trim() ?? '';
    if (url !== '' && !out.includes(url)) out.push(url);
  }
  return out;
}

export class TriggerRunner {
  private readonly options: TriggerRunnerOptions;
  private readonly urls: readonly string[];
  private pool: WsHostPool | undefined;
  private currentUrl: string | undefined;
  private socket: TriggerSocket | undefined;
  private reconnect: unknown = undefined;
  private heartbeat: unknown = undefined;
  private attempts = 0;
  private stopped = true;
  private enabled = false;
  private nextId = 1;
  private readonly taken = new Map<string, number>();
  /** The last frame of any kind: a head, a log, or a heartbeat answer. */
  private lastFrameAt: number | undefined;
  /** When the current socket opened, so the first frame gets a grace period. */
  private openedAt: number | undefined;
  private headValue: number | undefined;
  private headsSeen = 0;
  private eventsSeen = 0;
  private reconnects = 0;
  private coalesced = 0;
  private readingHead = false;
  private pendingHead: { number: Hex } | undefined;
  private lastCoalesceLog = Number.NEGATIVE_INFINITY;
  private lastBlindLog = Number.NEGATIVE_INFINITY;
  /** The prices the newest head read carried, or `undefined` before one. */
  private lastPrices: readonly HeadPrice[] | undefined;
  readonly reports: HeadReport[] = [];
  readonly rivalTakes: RivalTake[] = [];
  readonly oracleMoves: { asset: Address; accounts: number; block: number }[] = [];

  constructor(options: TriggerRunnerOptions) {
    this.options = options;
    this.urls = endpointList(options.url, options.urls);
  }

  get running(): boolean {
    return !this.stopped;
  }

  /** The newest head the socket delivered, or `undefined` before the first one. */
  get head(): number | undefined {
    return this.headValue;
  }

  /**
   * The prices the newest head read carried. `undefined` means no head has been
   * read yet (or the multicall trigger is off), so the caller must read them.
   */
  get prices(): readonly HeadPrice[] | undefined {
    return this.lastPrices;
  }

  private get silenceMs(): number {
    return this.options.silenceMs ?? PUSH_SILENCE_MS;
  }

  private get heartbeatMs(): number {
    return this.options.heartbeatMs ?? PUSH_HEARTBEAT_MS;
  }

  /**
   * Where the push lane stands, and the one line that says it.
   *
   * `live` needs a frame, not a connection: a socket that opened and then said
   * nothing is `degraded`, because being connected proves a route and says
   * nothing about whether the chain is reaching us. Silence past the limit is
   * `blind`, which is a failure of the watch and not a quiet market.
   */
  health(): PushHealth {
    const now = this.timers.now();
    const since = this.lastFrameAt !== undefined ? now - this.lastFrameAt : undefined;
    const grace = this.openedAt !== undefined ? now - this.openedAt : undefined;
    const silent = since !== undefined ? since > this.silenceMs : grace !== undefined && grace > this.silenceMs;
    const state: PushState = !this.enabled
      ? 'off'
      : silent
        ? 'blind'
        : this.socket !== undefined && this.lastFrameAt !== undefined
          ? 'live'
          : 'degraded';
    const age = since ?? grace ?? null;
    return {
      state,
      connected: this.socket !== undefined,
      lastFrameAgeMs: age,
      heads: this.headsSeen,
      events: this.eventsSeen,
      reconnects: this.reconnects,
      coalesced: this.coalesced,
      line:
        `push ${state}: one socket, heads ${this.headsSeen}, pool events ${this.eventsSeen}, ` +
        `${this.reconnects} reconnect(s), ${this.coalesced} coalesced, last frame ${age === null ? 'never' : `${age} ms ago`}`,
    };
  }

  /** Why the watch cannot see right now, or `undefined` when it can. */
  blindness(): string | undefined {
    const health = this.health();
    return pushBlindness({ state: health.state, lastFrameAgeMs: health.lastFrameAgeMs, silenceMs: this.silenceMs });
  }

  /**
   * The loud line, once per window.
   *
   * A dead socket reports once a minute, not once per attempt: a reconnect every
   * second must not become sixty lines a minute in the keeper log. The line names
   * the limit and says what is still watching, so it cannot be read as calm.
   */
  private loudBlind(reason: string): void {
    const now = this.timers.now();
    if (now - this.lastBlindLog < 60_000) return;
    this.lastBlindLog = now;
    const report = this.options.loud ?? this.options.log;
    report(
      `push BLIND: ${reason}. The socket is not delivering, so this keeper cannot see a head or a pool event; ` +
        'the poll floor is the only watcher. This is not "no opportunities".',
    );
  }

  /** An account a rival already took at this block is not hot any more. */
  isTaken(user: Address, block: number): boolean {
    const at = this.taken.get(user.toLowerCase());
    return at !== undefined && at >= block;
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    // Check the priority accounts now, before waiting for a head or the poll.
    void this.checkPriorityAtStartup().catch((err: unknown) => {
      this.options.log(
        `triggers: startup priority check failed: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`,
      );
    });
    if (!this.options.flags.socket) {
      this.options.log('triggers: socket off; the poller keeps its own schedule');
      return;
    }
    if (this.options.url === undefined) {
      this.options.log('triggers: no websocket endpoint; polling only, no head trigger');
      return;
    }
    const badUrl = socketUrlRefusal(this.options.url);
    if (badUrl !== undefined) {
      // A wrong scheme is refused here, not retried: one bad variable must not
      // become a socket that opens and closes once a second.
      this.options.log(`triggers: ${badUrl}`);
      return;
    }
    const endpoints: string[] = [];
    for (const url of this.urls) {
      const refusal = socketUrlRefusal(url);
      if (refusal !== undefined) {
        this.options.log(`triggers: ${refusal}`);
        continue;
      }
      endpoints.push(url);
    }
    if (endpoints.length === 0) return;
    const timers = this.timers;
    this.pool = new WsHostPool({
      urls: endpoints,
      now: () => timers.now(),
      baseCooldownMs: this.options.backoffMs ?? 1_000,
      maxCooldownMs: this.options.maxBackoffMs ?? 60_000,
      closeThreshold: 2,
      log: (level, line) => {
        if (level === 'error') (this.options.loud ?? this.options.log)(line);
        else this.options.log(line);
      },
    });
    this.enabled = true;
    this.scheduleHeartbeat();
    this.open();
  }

  /**
   * Read the priority accounts at the current head, before any head frame or
   * poll can arrive. A crossing goes into the hot list and wakes the keeper.
   * Only the priority list is read here: the normal watchlist waits for a sweep.
   */
  async checkPriorityAtStartup(): Promise<HeadReport | undefined> {
    const priority = this.options.priorityUsers?.() ?? [];
    const currentBlock = this.options.currentBlock;
    if (priority.length === 0 || currentBlock === undefined) return undefined;
    let block: number;
    try {
      block = parseInt((await currentBlock()).toString(), 10);
    } catch (err) {
      const warn = this.options.log;
      warn(
        `triggers: startup priority check FAILED reading the block: ${
          err instanceof Error ? err.message.split('\n')[0] : String(err)
        }`,
      );
      return undefined;
    }
    const users = priority.filter((user) => !this.isTaken(user, block));
    if (users.length === 0) return undefined;
    const seenAt = this.timers.now();
    const report = await readAccountsAtHead({
      block,
      users,
      pool: this.options.pool,
      accountDataAbi: this.options.accountDataAbi,
      call: this.options.call,
      now: () => this.timers.now(),
      transport: 'poll',
      seenAt,
      armHealthFactor: this.options.armHealthFactor ?? 1.02,
    });
    this.reports.push(report);
    if (report.status === 'FAILED') {
      this.options.log(
        `triggers: startup priority check at block ${block} FAILED after ${report.ms} ms (${report.error ?? 'unknown'}) — skipped, never read as zero`,
      );
      return report;
    }
    this.options.onHealth?.(report.readings, block);
    let pushed = 0;
    for (const crossing of report.crossed) {
      const added =
        this.options.hot?.push({
          user: crossing.user,
          healthFactor: crossing.healthFactor,
          block,
          at: this.timers.now(),
          source: 'head',
        }) ?? false;
      if (added) pushed += 1;
    }
    this.options.log(
      `triggers: startup priority check at block ${block} accounts ${report.accountsRead}/${report.accounts} ` +
        `crossed ${report.crossed.length} pushed ${pushed} read ${report.ms} ms`,
    );
    if (report.crossed.length > 0) {
      this.options.onCross?.(report.crossed, block, this.timers.now() - seenAt);
    }
    return report;
  }

  /** One heartbeat timer for the life of the lane, not one per socket. */
  private scheduleHeartbeat(): void {
    // Zero switches the heartbeat off, which a test with a synchronous clock uses.
    if (this.stopped || this.heartbeatMs <= 0) return;
    const beat = (): void => {
      this.heartbeat = undefined;
      if (this.stopped) return;
      this.heartbeatTick();
      this.scheduleHeartbeat();
    };
    this.heartbeat = this.timers.setTimeout(beat, this.heartbeatMs);
  }

  /**
   * A request on the same socket, then a silence check.
   *
   * The request gives the far end something to answer, so a healthy socket has
   * a frame in every window and a quiet one is provably dead. The check is on the
   * age of the last frame of any kind, so an answer to the heartbeat counts.
   */
  private heartbeatTick(): void {
    if (this.socket !== undefined) this.request('eth_blockNumber', []);
    const health = this.health();
    if (health.state !== 'blind') return;
    this.loudBlind(`no frame for ${health.lastFrameAgeMs ?? 'an unknown time'} ms`);
    // A socket that is open and silent is closed and replaced: keeping it open
    // hides the fault behind a connection that looks alive. A socket that is
    // already gone is left to the reconnect timer, which is the only timer that
    // may open a second socket.
    if (this.socket !== undefined) this.lost('the heartbeat found no frame');
  }

  stop(): void {
    this.stopped = true;
    if (this.reconnect !== undefined) this.timers.clearTimeout(this.reconnect);
    this.reconnect = undefined;
    if (this.heartbeat !== undefined) this.timers.clearTimeout(this.heartbeat);
    this.heartbeat = undefined;
    if (this.pendingHead !== undefined) this.pendingHead = undefined;
    const socket = this.socket;
    this.socket = undefined;
    this.currentUrl = undefined;
    socket?.close();
  }

  private get timers(): TriggerTimers {
    return (
      this.options.timers ?? {
        setTimeout: (handler, ms) => setTimeout(handler, ms),
        clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
        now: () => Date.now(),
      }
    );
  }

  private open(): void {
    if (this.stopped || this.options.url === undefined) return;
    const pool = this.pool;
    if (pool === undefined) return;
    if (pool.loopStopped) {
      (this.options.loud ?? this.options.log)(
        'triggers: websocket DEATH LOOP stop is active; not reconnecting until a real frame or a person clears it',
      );
      return;
    }
    const url = pool.current();
    if (url === undefined) {
      // Every host is cooling. The wait must still grow when the sole host keeps
      // failing: a fixed cooldown wait would repeat 1000, 2000, 2000 forever.
      // The pool's cooldown is the floor; the attempt ladder is the other floor.
      const base = this.options.backoffMs ?? 1_000;
      const ceiling = this.options.maxBackoffMs ?? 60_000;
      const ladder = Math.min(ceiling, base * 2 ** Math.max(0, this.attempts));
      const wait = Math.max(1, pool.readyInMs(), ladder);
      const cooling = pool.describeCooling();
      (this.options.loud ?? this.options.log)(
        `triggers: websocket FAILED: every websocket host is in cooldown (${cooling === '' ? 'none' : cooling}); ` +
          `waiting ${wait} ms for the earliest cooldown end; the poller keeps watching and this is not "no opportunities"`,
      );
      if (this.reconnect === undefined) {
        this.reconnect = this.timers.setTimeout(() => {
          this.reconnect = undefined;
          if (!this.stopped && this.options.flags.socket) this.open();
        }, wait);
      }
      return;
    }
    this.currentUrl = url;
    let socket: TriggerSocket;
    try {
      socket = this.options.connect(url);
    } catch (err) {
      this.lost(`the socket could not open: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
      return;
    }
    this.socket = socket;
    socket.onOpen(() => {
      // Attempts are NOT reset here. A socket that opens and closes every second
      // would otherwise restart the backoff at 1 s forever; the reset happens
      // when a subscription delivers a head or a log, which is the proof the
      // connection works.
      this.openedAt = this.timers.now();
      this.options.log(`triggers: socket open (attempt ${this.attempts + 1}); waiting for the first head`);
      this.request('eth_subscribe', ['newHeads']);
      if (this.options.flags.oracle) this.request('eth_subscribe', ['logs', { address: this.options.oracle }]);
      // One subscription, one topic filter, five events. A pool log this lane
      // does not name is refused in `onLog`, never decoded as a liquidation.
      if (this.options.flags.rival) {
        this.request('eth_subscribe', ['logs', { address: this.options.pool, topics: [poolEventTopics()] }]);
      }
    });
    socket.onMessage((data) => this.onMessage(data));
    socket.onClose(() => this.lost('the socket closed'));
    socket.onError((message) => this.lost(message));
  }

  private request(method: string, params: unknown[]): void {
    const socket = this.socket;
    if (socket === undefined) return;
    // A socket still CONNECTING must not be sent to: Node throws `Sent before
    // connected.` from a timer and that used to reach the fatal handler as an
    // uncaughtException. The open handler sends the subscriptions; a heartbeat
    // that fires before open is skipped, and the silence check reconnects.
    if (socket.isOpen !== undefined && !socket.isOpen()) return;
    const id = this.nextId;
    try {
      socket.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
      this.nextId += 1;
    } catch (err) {
      const message = `the socket send failed: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`;
      this.options.log(`triggers: ${message}`);
      this.lost(message);
    }
  }

  /**
   * A dropped socket is never fatal. The host failure is recorded in the
   * socket pool: below the close threshold the same host is retried with the
   * growing backoff; at the threshold the host is cooled and the next
   * websocket host is opened at once. When every host is cooling the line says
   * FAILED and the timer waits for the earliest cooldown end.
   */
  private lost(reason: string, immediate = false): void {
    if (this.stopped) return;
    if (this.reconnect !== undefined) return;
    const url = this.currentUrl ?? this.options.url;
    const host = url === undefined ? '(no url)' : URL.canParse(url) ? new URL(url).host : 'a socket';
    const socket = this.socket;
    this.socket = undefined;
    this.openedAt = undefined;
    this.currentUrl = undefined;
    this.reconnects += 1;
    socket?.close();
    this.attempts += 1;
    const outcome = url !== undefined && this.pool !== undefined ? this.pool.fail(url, reason, immediate) : undefined;
    let delay: number;
    let extra = '';
    if (outcome !== undefined) {
      delay = outcome.delayMs;
      if (outcome.cooling) {
        extra =
          outcome.nextHost !== undefined && outcome.nextHost !== outcome.host
            ? `; cooling the host and moving to websocket host ${outcome.nextHost}`
            : '; host in cooldown, retrying when the cooldown ends';
      }
      if (outcome.allCooling) extra += '; websocket FAILED: every host is in cooldown';
    } else {
      const ceiling = this.options.maxBackoffMs ?? 60_000;
      const base = this.options.backoffMs ?? 1_000;
      delay = Math.min(ceiling, base * 2 ** (this.attempts - 1));
    }
    const line = `triggers: ${reason} at ${host}${extra}; reconnecting with backoff`;
    if (outcome?.allCooling === true) (this.options.loud ?? this.options.log)(line);
    else this.options.log(line);
    this.reconnect = this.timers.setTimeout(() => {
      this.reconnect = undefined;
      if (!this.stopped && this.options.flags.socket) this.open();
    }, Math.max(0, delay));
  }

  private onMessage(data: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(data);
      // strict: a frame that is not JSON is not a head or a log; the socket is still alive
    } catch {
      return;
    }
    if (typeof parsed !== 'object' || parsed === null) return;
    // Any frame at all is proof the lane is delivering: a heartbeat answer counts,
    // because silence is the fault this measures.
    this.lastFrameAt = this.timers.now();
    const message = parsed as { method?: unknown; params?: { result?: unknown }; error?: { message?: string } };
    if (message.error !== undefined) {
      const text = message.error.message ?? 'no message';
      this.loudBlind(`the socket refused a request: ${text}`);
      if (looksRateLimited(text)) this.lost(`the socket refused a request: ${text}`, true);
      return;
    }
    if (message.method !== 'eth_subscription') return;
    const result = message.params?.result;
    if (result === null || typeof result !== 'object') return;
    // The first real event is the only proof the socket works: only now does the
    // backoff start again from its base and the host leave its failure count.
    this.attempts = 0;
    if (this.currentUrl !== undefined) this.pool?.success(this.currentUrl);
    if ('number' in result) {
      const head = result as { number: Hex };
      this.headsSeen += 1;
      this.headValue = parseInt(BigInt(head.number).toString(), 10);
      void this.onHead(head).catch((err: unknown) => {
        this.options.log(`triggers: head read failed: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
      });
      return;
    }
    if ('topics' in result) {
      this.eventsSeen += 1;
      void this.onLog(result as { address: Address; topics: Hex[]; data: Hex; transactionHash: Hex; blockNumber: Hex }).catch(
        (err: unknown) => {
          this.options.log(`triggers: pool log failed: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
        },
      );
    }
  }

  /**
   * One head, or the newest one once the read is free.
   *
   * Base seals a block every 200 ms and a read of the watchlist can take longer
   * than that, so a head that arrives mid-read is folded into the newest head
   * rather than queued: the work stays bounded, the newest block is the one read,
   * and the count of folded heads is reported instead of growing a backlog.
   */
  private async onHead(head: { number: Hex }): Promise<void> {
    if (this.readingHead) {
      this.pendingHead = head;
      this.coalesced += 1;
      const now = this.timers.now();
      if (now - this.lastCoalesceLog >= 60_000) {
        this.lastCoalesceLog = now;
        this.options.log(
          `triggers: backpressure: ${this.coalesced} head(s) arrived while a read was in flight; ` +
            'the newest head is read once the read finishes, so no backlog builds',
        );
      }
      return;
    }
    this.readingHead = true;
    try {
      await this.readOneHead(head);
    } finally {
      this.readingHead = false;
      const next = this.pendingHead;
      this.pendingHead = undefined;
      if (next !== undefined && !this.stopped) {
        void this.onHead(next).catch((err: unknown) => {
          this.options.log(`triggers: head read failed: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
        });
      }
    }
  }

  private async readOneHead(head: { number: Hex }): Promise<void> {
    const seenAt = this.timers.now();
    const block = parseInt(BigInt(head.number).toString(), 10);
    const priority = this.options.priorityUsers?.() ?? [];
    const everyBlock = this.options.everyBlockUsers?.() ?? [];
    const seen = new Set<string>();
    const users = [...priority, ...everyBlock, ...this.options.users()].filter((user) => {
      const key = user.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return !this.isTaken(user, block);
    });
    if (!this.options.flags.multicall) {
      this.options.log(`triggers: head ${block} (multicall off; the poller reads the watchlist)`);
      return;
    }
    const report = await readAccountsAtHead({
      block,
      users,
      pool: this.options.pool,
      accountDataAbi: this.options.accountDataAbi,
      call: this.options.call,
      now: () => this.timers.now(),
      transport: 'ws',
      seenAt,
      armHealthFactor: this.options.armHealthFactor ?? 1.02,
      oracle: this.options.oracleForPrices,
      assets: this.options.assets?.() ?? [],
    });
    this.reports.push(report);
    if (report.status !== 'FAILED') this.options.onHealth?.(report.readings, report.block);
    // Hand the prices over before the wake, so a loop woken by this head reads
    // the prices from this block and not the last one.
    this.lastPrices = report.prices;
    this.options.onHead?.(report);
    if (report.status === 'FAILED') {
      this.options.log(
        `triggers: head ${report.block} FAILED after ${report.ms} ms (${report.error ?? 'unknown'}) — skipped, never read as zero`,
      );
      return;
    }
    // Hand the crossings to the keeper's own list, at this block, then wake it.
    // A rival that took an account at this block was already filtered out of the
    // read, and `push` refuses it again, so no work is repeated.
    let pushed = 0;
    for (const crossing of report.crossed) {
      const added =
        this.options.hot?.push({
          user: crossing.user,
          healthFactor: crossing.healthFactor,
          block: report.block,
          at: this.timers.now(),
          source: 'head',
        }) ?? false;
      if (added) pushed += 1;
    }
    this.options.log(
      `triggers: head ${report.block} accounts ${report.accountsRead}/${report.accounts} hot ${report.hot} ` +
        `crossed ${report.crossed.length} pushed ${pushed} read ${report.ms} ms`,
    );
    if (report.crossed.length > 0) {
      this.options.onCross?.(report.crossed, report.block, this.timers.now() - report.seenAt);
    }
  }

  private async onLog(log: {
    address: Address;
    topics: Hex[];
    data: Hex;
    transactionHash: Hex;
    blockNumber: Hex;
  }): Promise<void> {
    const address = log.address.toLowerCase();
    if (this.options.flags.oracle && address === this.options.oracle.toLowerCase()) {
      const asset = oracleAssetFromLog(log);
      if (asset === undefined) return;
      const accounts = this.options.users();
      const block = parseInt(BigInt(log.blockNumber).toString(), 10);
      this.oracleMoves.push({ asset, accounts: accounts.length, block });
      this.options.onOracleMove?.(asset, accounts, block);
      this.options.log(`triggers: oracle moved ${asset} at ${block}; re-reading the accounts that hold it`);
      return;
    }
    if (this.options.flags.rival && address === this.options.pool.toLowerCase()) {
      // Five events, one decoder. A log this lane cannot name is a refusal with
      // its topic, logged once per event, not a crash inside a void-ed promise.
      const read = readPoolEvent(log);
      if (!read.ok) {
        // Both refusal codes are handled here: named, logged and dropped. A log
        // this lane does not know is a fact about the pool, never a crash.
        const why = read.code === 'not_a_pool_event' ? 'not one of the five pool events' : 'undecodable';
        this.options.log(`triggers: pool log refused (${read.code}: ${why}): ${read.detail}`);
        return;
      }
      if (read.event.kind === 'LiquidationCall') {
        await this.onRivalLog(log);
        return;
      }
      this.options.onPoolEvent?.(read.event);
      this.options.log(
        `triggers: pool ${read.event.kind} at ${read.event.block} for ${read.event.user}; ` +
          'the keeper reads that account at its own block',
      );
    }
  }

  private async onRivalLog(log: {
    topics: Hex[];
    data: Hex;
    transactionHash: Hex;
    blockNumber: Hex;
  }): Promise<void> {
    let gasPrice: bigint | null;
    try {
      gasPrice = await this.options.gasPriceOf(log.transactionHash);
      // strict: a failed transaction read is carried as null and printed as FAILED, never read as zero gas
    } catch {
      gasPrice = null;
    }
    const take = rivalTake({
      log: {
        address: this.options.pool,
        topics: log.topics,
        data: log.data,
        transactionHash: log.transactionHash,
        blockNumber: BigInt(log.blockNumber),
      },
      bonusBps: this.options.bonusBps ?? 0,
      gasPriceWei: gasPrice,
      at: new Date(this.timers.now()).toISOString(),
    });
    this.taken.set(take.user.toLowerCase(), take.block);
    this.rivalTakes.push(take);
    this.options.writeMissed(missedLine(take));
    this.options.log(
      `triggers: rival took ${take.user} at ${take.block} — liquidator ${take.liquidator}, tx ${take.txHash}, gas ${take.gasPriceGwei ?? 'FAILED'} gwei, profit ${take.profit}`,
    );
    this.options.onRival?.(take);
  }
}

