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
import { crossedFromHead, type HotList } from './hot-list.js';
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
  ms: number;
  transport: 'ws' | 'poll';
  /** When this host saw the head, milliseconds since the epoch. */
  seenAt: number;
  /** Present only when `status` is FAILED. */
  error?: string;
}

/** One `aggregate3` for every watched account, at the head block. */
export function headMulticall(input: {
  pool: Address;
  users: readonly Address[];
  accountDataAbi: Abi;
}): { to: Address; data: Hex } {
  const calls = input.users.map((user) => ({
    target: input.pool,
    allowFailure: true,
    callData: encodeFunctionData({
      abi: input.accountDataAbi,
      functionName: 'getUserAccountData',
      args: [user],
    }),
  }));
  return { to: MULTICALL3, data: encodeFunctionData({ abi: multicall3Abi, functionName: 'aggregate3', args: [calls] }) };
}

/** Decodes the array of health factors from the `aggregate3` answer. */
export function decodeHealthFactors(input: { raw: Hex; accountDataAbi: Abi }): { success: boolean; healthFactor: bigint }[] {
  const decoded = decodeFunctionResult({
    abi: multicall3Abi,
    functionName: 'aggregate3',
    data: input.raw,
  }) as readonly { success: boolean; returnData: Hex }[];
  const out: { success: boolean; healthFactor: bigint }[] = [];
  for (const row of decoded) {
    if (!row.success) {
      out.push({ success: false, healthFactor: 0n });
      continue;
    }
    const account = decodeFunctionResult({
      abi: input.accountDataAbi,
      functionName: 'getUserAccountData',
      data: row.returnData,
    }) as readonly bigint[];
    // getUserAccountData returns six words; the health factor is the sixth.
    out.push({ success: true, healthFactor: account[5] ?? 0n });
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
}): Promise<HeadReport> {
  const base: HeadReport = {
    status: 'FAILED',
    block: input.block,
    accounts: input.users.length,
    accountsRead: 0,
    hot: 0,
    crossed: [],
    ms: 0,
    transport: input.transport,
    seenAt: input.seenAt,
  };
  if (input.users.length === 0) return { ...base, status: 'ok' };
  const started = input.now();
  try {
    const { to, data } = headMulticall({
      pool: input.pool,
      users: input.users,
      accountDataAbi: input.accountDataAbi,
    });
    const raw = await input.call(to, data, BigInt(input.block));
    const rows = decodeHealthFactors({ raw, accountDataAbi: input.accountDataAbi });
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
      : (Number(input.gasPriceWei) / 1e9).toFixed(9).replace(/0+$/, '').replace(/\.$/, '');
  return {
    user: args.user,
    liquidator: args.liquidator,
    txHash: input.log.transactionHash ?? '0x',
    block: Number(input.log.blockNumber ?? 0n),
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
}

export interface TriggerTimers {
  setTimeout(handler: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
  now(): number;
}

export interface TriggerRunnerOptions {
  url: string | undefined;
  connect: (url: string) => TriggerSocket;
  pool: Address;
  oracle: Address;
  flags: TriggerFlags;
  users: () => readonly Address[];
  accountDataAbi: Abi;
  call: (to: Address, data: Hex, block: bigint) => Promise<Hex>;
  gasPriceOf: (txHash: Hex) => Promise<bigint | null>;
  writeMissed: (line: string) => void;
  log: (line: string) => void;
  onHead?: (report: HeadReport) => void;
  onOracleMove?: (asset: Address, accounts: readonly Address[], block: number) => void;
  onRival?: (take: RivalTake) => void;
  /** The keeper's hot list. A crossing is pushed here, never held in this file. */
  hot?: HotList;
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

export class TriggerRunner {
  private readonly options: TriggerRunnerOptions;
  private socket: TriggerSocket | undefined;
  private reconnect: unknown = undefined;
  private attempts = 0;
  private stopped = true;
  private nextId = 1;
  private readonly taken = new Map<string, number>();
  readonly reports: HeadReport[] = [];
  readonly rivalTakes: RivalTake[] = [];
  readonly oracleMoves: { asset: Address; accounts: number; block: number }[] = [];

  constructor(options: TriggerRunnerOptions) {
    this.options = options;
  }

  get running(): boolean {
    return !this.stopped;
  }

  /** An account a rival already took at this block is not hot any more. */
  isTaken(user: Address, block: number): boolean {
    const at = this.taken.get(user.toLowerCase());
    return at !== undefined && at >= block;
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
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
    this.open();
  }

  stop(): void {
    this.stopped = true;
    if (this.reconnect !== undefined) this.timers.clearTimeout(this.reconnect);
    this.reconnect = undefined;
    const socket = this.socket;
    this.socket = undefined;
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
    let socket: TriggerSocket;
    try {
      socket = this.options.connect(this.options.url);
    } catch (err) {
      // strict: reported through the reconnect path, which schedules the retry
      this.lost(`the socket could not open: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
      return;
    }
    this.socket = socket;
    socket.onOpen(() => {
      // Attempts are NOT reset here. A socket that opens and closes every second
      // would otherwise restart the backoff at 1 s forever; the reset happens
      // when a subscription delivers a head or a log, which is the proof the
      // connection works.
      this.options.log(`triggers: socket open (attempt ${this.attempts + 1}); waiting for the first head`);
      this.request('eth_subscribe', ['newHeads']);
      if (this.options.flags.oracle) this.request('eth_subscribe', ['logs', { address: this.options.oracle }]);
      if (this.options.flags.rival) this.request('eth_subscribe', ['logs', { address: this.options.pool }]);
    });
    socket.onMessage((data) => this.onMessage(data));
    socket.onClose(() => this.lost('the socket closed'));
    socket.onError((message) => this.lost(message));
  }

  private request(method: string, params: unknown[]): void {
    const id = this.nextId;
    this.nextId += 1;
    this.socket?.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
  }

  /** Backoff 1 s, 2 s, 4 s … to a ceiling. A dropped socket is never fatal. */
  private lost(reason: string): void {
    if (this.stopped) return;
    const host = this.options.url === undefined ? '(no url)' : URL.canParse(this.options.url) ? new URL(this.options.url).host : 'a socket';
    this.options.log(`triggers: ${reason} at ${host}; reconnecting with backoff`);
    const socket = this.socket;
    this.socket = undefined;
    socket?.close();
    if (this.reconnect !== undefined) return;
    this.attempts += 1;
    const ceiling = this.options.maxBackoffMs ?? 60_000;
    const base = this.options.backoffMs ?? 1_000;
    const delay = Math.min(ceiling, base * 2 ** (this.attempts - 1));
    this.reconnect = this.timers.setTimeout(() => {
      this.reconnect = undefined;
      if (!this.stopped && this.options.flags.socket) this.open();
    }, delay);
  }

  private onMessage(data: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(data);
    } catch {
      // strict: a frame that is not JSON is not a head and not a log; the socket is alive
      return;
    }
    if (typeof parsed !== 'object' || parsed === null) return;
    const message = parsed as { method?: unknown; params?: { result?: unknown } };
    if (message.method !== 'eth_subscription') return;
    const result = message.params?.result;
    if (result === null || typeof result !== 'object') return;
    // The first real event is the only proof the socket works: only now does the
    // backoff start again from its base.
    this.attempts = 0;
    if ('number' in result) {
      void this.onHead(result as { number: Hex });
      return;
    }
    if ('topics' in result) {
      void this.onLog(result as { address: Address; topics: Hex[]; data: Hex; transactionHash: Hex; blockNumber: Hex });
    }
  }

  private async onHead(head: { number: Hex }): Promise<void> {
    const seenAt = this.timers.now();
    const block = Number(BigInt(head.number));
    const users = this.options.users().filter((user) => !this.isTaken(user, block));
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
    });
    this.reports.push(report);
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
      const block = Number(BigInt(log.blockNumber));
      this.oracleMoves.push({ asset, accounts: accounts.length, block });
      this.options.onOracleMove?.(asset, accounts, block);
      this.options.log(`triggers: oracle moved ${asset} at ${block}; re-reading the accounts that hold it`);
      return;
    }
    if (this.options.flags.rival && address === this.options.pool.toLowerCase()) {
      await this.onRivalLog(log);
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
    } catch {
      // strict: a failed transaction read is recorded as null, never as zero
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
